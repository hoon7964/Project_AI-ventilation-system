"""Cognito 로그인해서 API 시험용 토큰 받기 (cmd·curl·test_command.py 용)

사용 (저장소 맨 위 폴더):
  set VENT_COGNITO_CLIENT_ID=<sam deploy Outputs 의 DashboardClientId>
  py -3.12 cloud\\tools\\get_token.py
  -> 마지막 줄의 set VENT_TOKEN=... 를 복사해서 같은 cmd 창에 붙여 넣기 (1시간 유효)

처음 로그인이면 메일로 받은 임시 비밀번호를 넣고, 새 비밀번호를 정하라고 물어봐요.
비밀번호는 화면에 표시되지 않아요. 토큰은 비밀번호와 같으니 다른 사람에게 보내지 마세요.
"""
import base64
import getpass
import json
import os
import sys
import urllib.error
import urllib.request

REGION = "ap-southeast-2"
ENDPOINT = f"https://cognito-idp.{REGION}.amazonaws.com/"


def cognito(action, body):
    req = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(body).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/x-amz-json-1.1",
            "X-Amz-Target": f"AWSCognitoIdentityProviderService.{action}",
            "User-Agent": "vent-get-token/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        err = json.loads(e.read() or b"{}")
        sys.exit(f"[실패] {err.get('__type', e.code)}: {err.get('message', '')}")


def claims(jwt):
    part = jwt.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


def main():
    client_id = os.environ.get("VENT_COGNITO_CLIENT_ID") or input("DashboardClientId: ").strip()
    email = input("이메일: ").strip()
    password = getpass.getpass("비밀번호: ")
    r = cognito("InitiateAuth", {
        "AuthFlow": "USER_PASSWORD_AUTH",
        "ClientId": client_id,
        "AuthParameters": {"USERNAME": email, "PASSWORD": password},
    })
    if r.get("ChallengeName") == "NEW_PASSWORD_REQUIRED":
        print("처음 로그인이에요. 새 비밀번호를 정해 주세요 (8자 이상, 영문 소문자 + 숫자 포함).")
        new_pw = getpass.getpass("새 비밀번호: ")
        r = cognito("RespondToAuthChallenge", {
            "ChallengeName": "NEW_PASSWORD_REQUIRED",
            "ClientId": client_id,
            "Session": r["Session"],
            "ChallengeResponses": {"USERNAME": email, "NEW_PASSWORD": new_pw},
        })
    tokens = r.get("AuthenticationResult")
    if not tokens:
        sys.exit(f"[실패] 예상하지 못한 응답: {r.get('ChallengeName')}")
    info = claims(tokens["IdToken"])
    groups = info.get("cognito:groups", [])
    print(f"로그인 성공: {info.get('email')} / 그룹 {groups or '없음'} / {tokens['ExpiresIn'] // 60}분 유효")
    if not groups:
        print("※ 그룹이 없어요. ADMIN 또는 VIEW 그룹에 넣어야 해요.")
    print("\n아래 한 줄을 복사해서 이 cmd 창에 붙여 넣으세요:\n")
    print(f"set VENT_TOKEN={tokens['AccessToken']}")


if __name__ == "__main__":
    main()
