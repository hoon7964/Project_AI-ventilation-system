"""2. 대시보드 배포 준비 (한 번만 실행)

cloud/template.yaml 에 대시보드 호스팅을 추가한다.
- S3 버킷 vent-dashboard-<계정> (비공개, 직접 접근 불가)
- CloudFront 배포 (HTTPS 주소) + OAC: CloudFront 만 버킷을 읽을 수 있게
- 버킷 정책: 위 CloudFront 배포만 허용
- Cognito 로그인 허용 주소(CallbackURLs/LogoutURLs)에 CloudFront 주소 추가
- Outputs: DashboardUrl, DashboardBucketName, DashboardDistributionId
이미 적용돼 있으면 건너뛰고, 고칠 위치를 못 찾으면 아무것도 바꾸지 않고 멈춘다.

사용: (저장소 맨 위 폴더에서) py -3.12 cloud\\tools\\apply_hosting.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / "cloud" / "template.yaml"

HOSTING_BLOCK = """  # ═════════ C. 대시보드 배포 (S3 + CloudFront) ─ 정훈 작성 · 대원 리뷰 ═════════
  DashboardBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Sub vent-dashboard-${AWS::AccountId}
      PublicAccessBlockConfiguration:    # 인터넷에서 직접 못 읽게 (CloudFront 로만)
        BlockPublicAcls: true
        BlockPublicPolicy: true
        IgnorePublicAcls: true
        RestrictPublicBuckets: true
      BucketEncryption:
        ServerSideEncryptionConfiguration:
          - ServerSideEncryptionByDefault:
              SSEAlgorithm: AES256

  DashboardOAC:
    Type: AWS::CloudFront::OriginAccessControl
    Properties:
      OriginAccessControlConfig:
        Name: !Sub vent-dashboard-oac-${AWS::AccountId}
        Description: CloudFront 만 vent-dashboard 버킷을 읽도록
        OriginAccessControlOriginType: s3
        SigningBehavior: always
        SigningProtocol: sigv4

  DashboardDistribution:
    Type: AWS::CloudFront::Distribution
    Properties:
      DistributionConfig:
        Enabled: true
        Comment: vent-dashboard (열어조 환기 대시보드)
        DefaultRootObject: index.html
        HttpVersion: http2and3
        PriceClass: PriceClass_200        # 한국·아시아 포함
        Origins:
          - Id: dashboard-s3
            DomainName: !GetAtt DashboardBucket.RegionalDomainName
            OriginAccessControlId: !GetAtt DashboardOAC.Id
            S3OriginConfig:
              OriginAccessIdentity: ''
        DefaultCacheBehavior:
          TargetOriginId: dashboard-s3
          ViewerProtocolPolicy: redirect-to-https
          AllowedMethods: [GET, HEAD]
          CachedMethods: [GET, HEAD]
          Compress: true
          CachePolicyId: 658327ea-f89d-4fab-a63d-7e88639e58f6   # AWS 관리형 CachingOptimized
        CustomErrorResponses:             # 없는 주소로 들어와도 대시보드로
          - { ErrorCode: 403, ResponseCode: 200, ResponsePagePath: /index.html, ErrorCachingMinTTL: 10 }
          - { ErrorCode: 404, ResponseCode: 200, ResponsePagePath: /index.html, ErrorCachingMinTTL: 10 }

  DashboardBucketPolicy:
    Type: AWS::S3::BucketPolicy
    Properties:
      Bucket: !Ref DashboardBucket
      PolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Sid: AllowCloudFrontOnly
            Effect: Allow
            Principal: { Service: cloudfront.amazonaws.com }
            Action: s3:GetObject
            Resource: !Sub ${DashboardBucket.Arn}/*
            Condition:
              StringEquals:
                AWS:SourceArn: !Sub arn:aws:cloudfront::${AWS::AccountId}:distribution/${DashboardDistribution}

"""

OUTPUTS_BLOCK = """  DashboardUrl:
    Value: !Sub https://${DashboardDistribution.DomainName}/
  DashboardBucketName:
    Value: !Ref DashboardBucket
  DashboardDistributionId:
    Value: !Ref DashboardDistribution
"""

OLD_URLS = """      CallbackURLs:                      # 대시보드 배포 후 CloudFront 주소 추가
        - http://localhost:5173/
      LogoutURLs:
        - http://localhost:5173/
"""
NEW_URLS = """      CallbackURLs:                      # 로그인 후 돌아올 주소 (노트북 개발용 + 배포 주소)
        - http://localhost:5173/
        - !Sub https://${DashboardDistribution.DomainName}/
      LogoutURLs:
        - http://localhost:5173/
        - !Sub https://${DashboardDistribution.DomainName}/
"""


def fail(msg):
    print(f"[멈춤] {msg}")
    print("아무 파일도 바꾸지 않았어요. 이 화면을 캡처해서 보내 주세요.")
    sys.exit(1)


def main():
    if not TEMPLATE.exists():
        fail(f"{TEMPLATE} 가 없어요. 저장소 맨 위 폴더에서 실행했는지 확인해 주세요")
    text = TEMPLATE.read_text(encoding="utf-8")  # 줄바꿈(CRLF/LF)은 자동으로 \n 으로 읽힘
    if "DashboardDistribution:" in text:
        print("template.yaml: 이미 적용돼 있어요 (건너뜀)")
        return
    if "CognitoJwt" not in text or OLD_URLS not in text:
        fail("Cognito 설정(apply_cognito.py)이 먼저 적용돼 있어야 해요. 또는 CallbackURLs 부분이 바뀌었어요")
    if text.count("\nOutputs:\n") != 1:
        fail("template.yaml 에서 Outputs: 를 정확히 한 번 찾지 못했어요")
    text = text.replace(OLD_URLS, NEW_URLS)
    text = text.replace("\nOutputs:\n", "\n" + HOSTING_BLOCK + "Outputs:\n")
    text = text.rstrip() + "\n" + OUTPUTS_BLOCK
    TEMPLATE.write_text(text, encoding="utf-8", newline="")
    print("template.yaml: S3 버킷·CloudFront·OAC·버킷 정책, 로그인 허용 주소, Outputs 추가 ✔")
    print("다음: cd cloud → sam validate --lint → (리뷰 후) sam deploy")


if __name__ == "__main__":
    main()
