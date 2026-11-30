"""환기 종료 알림 규칙을 template 에 추가 (한 번만 실행)

팀원이 콘솔에서 만든 IoT Rule vent_actuator_end_to_notify 를 깃(template)에도 남긴다.
- ActuatorEndRule: vent/+/actuator 중 state = 'CLOSED' 만 vent-notify 로 보냄 (kind = 'END')
- ActuatorEndRuleInvokePermission: 이 규칙이 vent-notify 를 부를 수 있게
AlertRuleInvokePermission 바로 아래에 넣는다.
이미 적용돼 있으면 건너뛰고, 넣을 위치를 못 찾으면 아무것도 바꾸지 않고 멈춘다.

사용: (저장소 맨 위 폴더에서) py -3.12 cloud\\tools\\apply_actuator_end.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TEMPLATE = ROOT / "cloud" / "template.yaml"

ANCHOR = "      SourceArn: !GetAtt AlertRule.Arn\n"

BLOCK = """
  ActuatorEndRule:                     # 자동·안전으로 닫힐 때 <환기 종료> 알림 (수동 닫기는 Lambda 가 무시)
    Type: AWS::IoT::TopicRule
    Properties:
      RuleName: vent_actuator_end_to_notify
      TopicRulePayload:
        AwsIotSqlVersion: '2016-03-23'
        RuleDisabled: false
        Sql: "SELECT *, topic(2) AS device_id, 'END' AS kind FROM 'vent/+/actuator' WHERE state = 'CLOSED'"
        Actions:
          - Lambda:
              FunctionArn: !GetAtt NotifyFunction.Arn
        ErrorAction:
          S3:
            BucketName: !Ref DataBucket
            Key: 'errors/${topic()}/${timestamp()}-${newuuid()}.json'
            RoleArn: !GetAtt IotRuleRole.Arn

  ActuatorEndRuleInvokePermission:     # 위 규칙이 vent-notify 를 부를 수 있게
    Type: AWS::Lambda::Permission
    Properties:
      FunctionName: !GetAtt NotifyFunction.Arn
      Action: lambda:InvokeFunction
      Principal: iot.amazonaws.com
      SourceAccount: !Ref AWS::AccountId
      SourceArn: !GetAtt ActuatorEndRule.Arn
"""


def fail(msg):
    print(f"[멈춤] {msg}")
    print("아무 파일도 바꾸지 않았어요. 이 화면을 캡처해서 보내 주세요.")
    sys.exit(1)


def main():
    if not TEMPLATE.exists():
        fail(f"{TEMPLATE} 가 없어요. 저장소 맨 위 폴더에서 실행했는지 확인해 주세요.")
    text = TEMPLATE.read_text(encoding="utf-8")  # 줄바꿈(CRLF/LF)은 자동으로 \n 으로 읽힘
    if "ActuatorEndRule:" in text:
        print("이미 적용돼 있어요. 바꾼 것 없음 ✔")
        return
    for name in ("NotifyFunction:", "DataBucket:", "IotRuleRole:"):
        if name not in text:
            fail(f"template 에 {name} 가 없어요.")
    if text.count(ANCHOR) != 1:
        fail("AlertRuleInvokePermission 의 SourceArn 줄을 정확히 한 곳에서 찾지 못했어요.")
    text = text.replace(ANCHOR, ANCHOR + BLOCK)
    TEMPLATE.write_text(text, encoding="utf-8", newline="")
    print("template.yaml: ActuatorEndRule + ActuatorEndRuleInvokePermission 추가 ✔")
    print("다음: cd cloud → sam validate --lint")


if __name__ == "__main__":
    main()
