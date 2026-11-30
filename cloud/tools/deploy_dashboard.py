"""대시보드를 빌드해서 S3 에 올리고 CloudFront 캐시를 비운다 (대시보드를 고칠 때마다 실행)

사용: (저장소 맨 위 폴더에서, aws login 상태로) py -3.12 cloud\\tools\\deploy_dashboard.py
1) vent-cloud 스택 Outputs 에서 버킷·배포 ID·주소를 읽고
2) dashboard/.env 확인 → npm run build
3) dist/ 를 S3 에 올리고 (지난 파일은 지움), index.html 은 캐시하지 않게
4) CloudFront 에서 index.html 을 새로 받게 함 → 1~2분 뒤 반영
"""
import mimetypes
import subprocess
import sys
import time
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "dashboard"
DIST = DASH / "dist"
REGION = "ap-southeast-2"
STACK = "vent-cloud"
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


def stop(msg):
    sys.exit(f"[멈춤] {msg}")


def outputs():
    cf = boto3.client("cloudformation", region_name=REGION)
    stack = cf.describe_stacks(StackName=STACK)["Stacks"][0]
    out = {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}
    for k in ("DashboardBucketName", "DashboardDistributionId", "DashboardUrl"):
        if k not in out:
            stop(f"스택 Outputs 에 {k} 가 없어요. apply_hosting.py → sam deploy 를 먼저 해 주세요")
    return out


def check_env():
    env = DASH / ".env"
    if not env.exists():
        stop("dashboard/.env 가 없어요")
    keys = {line.split("=", 1)[0].strip() for line in env.read_text(encoding="utf-8-sig").splitlines() if "=" in line}
    missing = [k for k in ("VITE_API_URL", "VITE_COGNITO_DOMAIN", "VITE_COGNITO_CLIENT_ID") if k not in keys]
    if missing:
        stop(f"dashboard/.env 에 {', '.join(missing)} 가 없어요")


def build():
    print("▶ npm run build ...")
    r = subprocess.run("npm run build", cwd=DASH, shell=True)
    if r.returncode != 0 or not (DIST / "index.html").exists():
        stop("빌드에 실패했어요. 위의 빨간 오류를 캡처해 주세요")


def upload(bucket):
    s3 = boto3.client("s3", region_name=REGION)
    files = [p for p in DIST.rglob("*") if p.is_file()]
    keys = set()
    for p in files:
        key = p.relative_to(DIST).as_posix()
        keys.add(key)
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        # 빌드 파일 이름에 해시가 붙는 assets/ 는 오래 캐시, index.html 은 항상 새로
        cache = "no-cache" if key == "index.html" else "public, max-age=31536000, immutable" if key.startswith("assets/") else "public, max-age=300"
        s3.upload_file(str(p), bucket, key, ExtraArgs={"ContentType": ctype, "CacheControl": cache})
        print(f"  ↑ {key}")
    # 이번 빌드에 없는 예전 파일 정리
    old = []
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket):
        old += [o["Key"] for o in page.get("Contents", []) if o["Key"] not in keys]
    for i in range(0, len(old), 1000):
        s3.delete_objects(Bucket=bucket, Delete={"Objects": [{"Key": k} for k in old[i:i + 1000]]})
    if old:
        print(f"  ✕ 예전 파일 {len(old)}개 정리")
    return len(files)


def invalidate(dist_id):
    cfr = boto3.client("cloudfront")
    cfr.create_invalidation(
        DistributionId=dist_id,
        InvalidationBatch={"Paths": {"Quantity": 2, "Items": ["/", "/index.html"]}, "CallerReference": str(time.time())},
    )


def main():
    out = outputs()
    check_env()
    build()
    n = upload(out["DashboardBucketName"])
    invalidate(out["DashboardDistributionId"])
    print(f"\n✔ {n}개 파일 업로드 완료. 1~2분 뒤 아래 주소에서 확인하세요:\n  {out['DashboardUrl']}")


if __name__ == "__main__":
    main()
