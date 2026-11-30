"""D. Cognito 로그인 적용 (한 번만 실행)

cloud/template.yaml 과 cloud/command_api/app.py 를 고친다.
- template: 사용자 풀 vent-users, 그룹 ADMIN/VIEW, 앱 클라이언트 vent-dashboard, 로그인 도메인,
            HttpApi 에 JWT 인증(로그인 안 하면 모든 API 거부), Outputs 3개
- app.py  : 쓰기(POST/PUT)는 ADMIN 그룹만 허용
이미 적용돼 있으면 건너뛰고, 고칠 위치를 못 찾으면 아무것도 바꾸지 않고 멈춘다.

사용: (저장소 맨 위 폴더에서) py -3.12 cloud\\tools\\apply_cognito.py
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / "cloud" / "template.yaml"
APP = ROOT / "cloud" / "command_api" / "app.py"

AUTH_BLOCK = """      Auth:                            # D. 로그인 안 하면 모든 API 거부 (정훈)
        DefaultAuthorizer: CognitoJwt
        Authorizers:
          CognitoJwt:
            IdentitySource: $request.header.Authorization
            JwtConfiguration:
              issuer: !Sub https://cognito-idp.${AWS::Region}.amazonaws.com/${UserPool}
              audience:
                - !Ref DashboardClient
"""

COGNITO_BLOCK = """  # ═════════ D. 로그인 (Cognito) ─ 정훈 작성 · 대원 리뷰 ═════════
  UserPool:
    Type: AWS::Cognito::UserPool
    Properties:
      UserPoolName: vent-users
      UserPoolTier: LITE                 # 가장 기본 요금제 (기본 로그인 화면이면 충분)
      UsernameAttributes: [email]
      AutoVerifiedAttributes: [email]
      AdminCreateUserConfig:
        AllowAdminCreateUserOnly: true   # 회원가입 없음, 관리자가 계정 생성
      AccountRecoverySetting:
        RecoveryMechanisms:
          - { Name: verified_email, Priority: 1 }
      Policies:
        PasswordPolicy:
          MinimumLength: 8
          RequireLowercase: true
          RequireNumbers: true
          RequireSymbols: false
          RequireUppercase: false
          TemporaryPasswordValidityDays: 7

  AdminGroup:
    Type: AWS::Cognito::UserPoolGroup
    Properties:
      GroupName: ADMIN
      Description: 조회 + 버튼·설정 (대시보드 제어)
      Precedence: 1
      UserPoolId: !Ref UserPool

  ViewGroup:
    Type: AWS::Cognito::UserPoolGroup
    Properties:
      GroupName: VIEW
      Description: 조회만
      Precedence: 2
      UserPoolId: !Ref UserPool

  DashboardClient:
    Type: AWS::Cognito::UserPoolClient
    Properties:
      ClientName: vent-dashboard
      UserPoolId: !Ref UserPool
      GenerateSecret: false              # 브라우저 앱이라 비밀값 없음 (PKCE 사용)
      AllowedOAuthFlowsUserPoolClient: true
      AllowedOAuthFlows: [code]
      AllowedOAuthScopes: [openid, email, profile]
      SupportedIdentityProviders: [COGNITO]
      CallbackURLs:                      # 대시보드 배포 후 CloudFront 주소 추가
        - http://localhost:5173/
      LogoutURLs:
        - http://localhost:5173/
      ExplicitAuthFlows:                 # USER_PASSWORD_AUTH: 시험 도구(get_token.py)용
        - ALLOW_USER_SRP_AUTH
        - ALLOW_USER_PASSWORD_AUTH
        - ALLOW_REFRESH_TOKEN_AUTH
      PreventUserExistenceErrors: ENABLED
      EnableTokenRevocation: true
      AccessTokenValidity: 60
      IdTokenValidity: 60
      RefreshTokenValidity: 7
      TokenValidityUnits:
        AccessToken: minutes
        IdToken: minutes
        RefreshToken: days

  UserPoolDomain:                        # AWS 기본 로그인 화면 주소
    Type: AWS::Cognito::UserPoolDomain
    Properties:
      Domain: !Sub vent-aiot-${AWS::AccountId}
      UserPoolId: !Ref UserPool

"""

OUTPUTS_BLOCK = """  UserPoolId:
    Value: !Ref UserPool
  DashboardClientId:
    Value: !Ref DashboardClient
  CognitoDomain:
    Value: !Sub https://${UserPoolDomain}.auth.${AWS::Region}.amazoncognito.com
"""

ADMIN_CHECK = """    # D. 로그인: 쓰기(POST/PUT)는 ADMIN 그룹만 (조회 GET 은 로그인만 하면 됨)
    if not route.startswith("GET ") and not is_admin(event):
        return resp(403, {"error": "forbidden", "message": "ADMIN 권한이 필요해요"})
"""

IS_ADMIN_FUNC = '''def is_admin(event):
    """API Gateway JWT 인증이 넘겨준 토큰 정보에서 cognito:groups 에 ADMIN 이 있는지"""
    claims = (((event.get("requestContext") or {}).get("authorizer") or {}).get("jwt") or {}).get("claims") or {}
    groups = claims.get("cognito:groups", "")
    if isinstance(groups, list):
        return "ADMIN" in groups
    return re.search(r"\\bADMIN\\b", str(groups)) is not None  # HTTP API 는 "[ADMIN VIEW]" 처럼 문자열로 줌


'''


def fail(msg):
    print(f"[멈춤] {msg}")
    print("아무 파일도 바꾸지 않았어요. 이 화면을 캡처해서 보내 주세요.")
    sys.exit(1)


def patch_template(text):
    if "CognitoJwt" in text:
        print("template.yaml: 이미 적용돼 있어요 (건너뜀)")
        return None
    m = re.search(r"^  HttpApi:\r?\n    Type: AWS::Serverless::HttpApi\r?\n    Properties:\r?\n", text, re.M)
    if not m:
        fail("template.yaml 에서 HttpApi 의 Properties 를 찾지 못했어요")
    nl = "\r\n" if "\r\n" in text else "\n"
    text = text[: m.end()] + AUTH_BLOCK.replace("\n", nl) + text[m.end():]
    if text.count(f"{nl}Outputs:{nl}") != 1:
        fail("template.yaml 에서 Outputs: 를 정확히 한 번 찾지 못했어요")
    text = text.replace(f"{nl}Outputs:{nl}", nl + COGNITO_BLOCK.replace("\n", nl) + f"Outputs:{nl}")
    text = text.rstrip() + nl + OUTPUTS_BLOCK.replace("\n", nl)
    return text


def patch_app(text):
    if "def is_admin(event)" in text:
        print("command_api/app.py: 이미 적용돼 있어요 (건너뜀)")
        return None
    anchor = re.search(r'    route = event\.get\("routeKey", ""\)\r?\n    params = event\.get\("pathParameters"\) or \{\}\r?\n', text)
    if not anchor:
        fail("app.py 에서 handler 의 route/params 줄을 찾지 못했어요")
    nl = "\r\n" if "\r\n" in text else "\n"
    text = text[: anchor.end()] + ADMIN_CHECK.replace("\n", nl) + text[anchor.end():]
    marker = "# ───────── 수동 명령"
    if text.count(marker) != 1:
        fail("app.py 에서 '수동 명령' 구역 표시를 찾지 못했어요")
    text = text.replace(marker, IS_ADMIN_FUNC.replace("\n", nl) + marker)
    if "import re" not in text:
        fail("app.py 에 import re 가 없어요")
    return text


def main():
    for p in (TEMPLATE, APP):
        if not p.exists():
            fail(f"{p} 가 없어요. 저장소 맨 위 폴더에서 실행했는지 확인해 주세요")
    t_old = TEMPLATE.read_text(encoding="utf-8")
    a_old = APP.read_text(encoding="utf-8")
    t_new = patch_template(t_old)
    a_new = patch_app(a_old)
    # 둘 다 확인이 끝난 뒤에 저장 (반쪽만 바뀌지 않게)
    if t_new is not None:
        TEMPLATE.write_text(t_new, encoding="utf-8", newline="")
        print("template.yaml: Cognito 사용자 풀·그룹·클라이언트·도메인, HttpApi 인증, Outputs 추가 ✔")
    if a_new is not None:
        APP.write_text(a_new, encoding="utf-8", newline="")
        print("command_api/app.py: 쓰기 API 는 ADMIN 만 ✔")
    print("완료. 다음: cd cloud → sam validate → sam deploy")


if __name__ == "__main__":
    main()
