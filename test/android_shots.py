"""실행 로그에 적힌 화면 그림 꺼내기 (test/android_report.sh 가 적은 것).  python3 test/android_shots.py <로그 파일> <폴더>"""
import base64, os, re, sys

log, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
name, buf, n = None, [], 0
for line in open(log, encoding='utf-8', errors='replace'):
    line = re.sub(r'^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ', '', line.rstrip('\r\n'))
    if line.startswith('@@SHOT '):
        name, buf = re.sub(r'[^\w.-]', '_', line[7:].strip()), []
    elif line == '@@END' and name:
        open(os.path.join(out, name + '.jpg'), 'wb').write(base64.b64decode(''.join(buf)))
        name, n = None, n + 1
    elif name:
        buf.append(line)
print(n, '장')
