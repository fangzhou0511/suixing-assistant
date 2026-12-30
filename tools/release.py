"""Export the tested application from known source directories only. No signing state."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from hashlib import sha256
import json, re
root=Path(__file__).resolve().parents[1]
apk=root/'dist/随行助手.apk'
out=root/'dist/随行助手-电脑和安卓.zip'
report=json.loads((root/'evidence/mumu/live-v2/report.json').read_text(encoding='utf8'))
assert report['passed'] and report['installedApkVerified'] and report['answerMatched']
digest=sha256(apk.read_bytes()).hexdigest()
legacy=report['apkSha256']
# The previous wireless check belongs to the archived APK. Check this release independently.
runs=['round'+str(n) for n in range(7,22)]
for run in runs:
    result=json.loads((root/'evidence/mumu'/run/'report.json').read_text(encoding='utf8'))
    assert result['round']==run and result['mode']=='demo'
    assert all(result[k] is True for k in ('passed','installedApkVerified','submitted','reverseRemoved','testRemoved'))
    if run=='round12': archive3=result['apkSha256']
    if run=='round20': archive5=result['apkSha256']
    if run=='round21': assert result['apkSha256']==digest and result['purgeVerified'] and result['appRemoved'] and result['tempRemoved']
latest=json.loads((root/'evidence/mumu/live-v3/report.json').read_text(encoding='utf8'))
assert latest['apkSha256']==archive3 and latest['mode']=='live'
assert all(latest[k] is True for k in ('passed','installedApkVerified','submitted','answerMatched','androidUnpaired',
    'desktopRevoked','reverseRemoved','testRemoved','appRemoved','tempRemoved','serverClosed'))
codex=json.loads((root/'evidence/mumu/live-v3/codex.json').read_text(encoding='utf8'))
assert latest['codex']==codex and codex['apkSha256']==archive3 and codex['login']=='ChatGPT'
assert codex['ephemeral'] and codex['matchingReply'] and codex['isolatedStore'] and codex['completedCount']==1
for extra,expected in [('backup-v5',archive5),('live-v5',archive5),('backup-v6',digest),('live-v6',digest)]:
    current=json.loads((root/'evidence/mumu'/extra/'report.json').read_text(encoding='utf8'))
    assert current['apkSha256']==expected
    assert all(current[k] is True for k in ('passed','installedApkVerified','reverseRemoved','testRemoved'))
    if extra.startswith('backup'):assert not current['submitted']
    else:
        assert current['mode']=='live' and current['submitted'] and current['answerMatched'] and current['androidUnpaired'] and current['desktopRevoked']
        receipt=json.loads((root/'evidence/mumu'/extra/'codex.json').read_text(encoding='utf8'))
        assert current['codex']==receipt and receipt['login']=='ChatGPT' and receipt['matchingReply'] and receipt['ephemeral'] and receipt['isolatedStore']
wireless=json.loads((root/'evidence/mumu/wireless/report.json').read_text(encoding='utf8'))
assert wireless['apkSha256']==legacy and wireless['mode']=='wireless'
assert all(wireless[k] is True for k in ('passed','noReverse','privateDownloadVerified','installedApkVerified',
                                         'privatePaired','submitted','answerMatched','androidUnpaired','desktopRevoked','testRemoved'))
assert wireless['codex']['completedCount']==1 and wireless['codex']['ephemeral'] and wireless['codex']['isolatedStore']
assert digest==json.loads((root/'evidence/host.json').read_text(encoding='utf8'))['apkSha256']
assert sha256((root/'dist/SuixingNet.exe').read_bytes()).hexdigest()==(root/'private-net/SHA256').read_text().strip()
with ZipFile(apk) as package:
    assert package.testzip() is None
    for part in (root/'android/ui').iterdir():
        assert part.read_bytes()==package.read('assets/ui/'+part.name)
    assert not any('probe.js' in n for n in package.namelist())
items={'dist/随行助手.apk','第一次使用.html','启动随行助手.cmd','开发手册.md','本地调试与演示.cmd',
       'dist/SuixingNet.exe','private-net/SHA256','private-net/THIRD-PARTY-NOTICES.txt',
       'private-net/go.mod','private-net/go.sum','private-net/main.go','private-net/main_test.go','private-net/power_windows.go',
       'evidence/backend-v2.txt','evidence/private-net.txt','evidence/host.json','evidence/mumu/wireless/report.json',
       'evidence/panel/login.png','evidence/panel/dns.png','evidence/panel/ready.png',
       '安卓手机个人助手方案调研.md','安卓个人助手开发计划.md','电脑中转与Codex接口设计.md',
       'package.json','build-android.mjs','.gitignore','evidence/backend-tests.txt',
       'evidence/p0.json','evidence/p1.json','evidence/p3.json','evidence/sync.json',
       'android/lib/core-3.5.4.jar','android/lib/LICENSE-ZXing.txt'}
groups={'bridge':('mjs','py'),'contracts':('md',),'docs':('md','html'),'tools':('py','mjs'),'console':('html','js','css'),
        'android/app':('java','xml'),'android/ui':('html','css','js'),
        'android/mumu-test':('xml','java','js'),'tests':('mjs',),'tests/ui-shots':('png',)}
for name,ext in groups.items():
    for p in (root/name).rglob('*'):
        if p.is_file() and p.suffix[1:] in ext:
            items.add(p.relative_to(root).as_posix())
for run in ['round1','round2','round3','live','round4','round5','round6','live-v2','live-v3','live-v5','backup-v5','live-v6','backup-v6',*runs]:
    folder=root/'evidence/mumu'/run
    assert json.loads((folder/'report.json').read_text('utf8'))['passed']
    for p in folder.iterdir():
        if p.name in ('report.json','codex.json') or run in runs and re.fullmatch(r'(?:0[6-9]|1[0-2])-[a-zA-Z-]+\.png',p.name) or run not in runs+['live-v3'] and re.fullmatch(r'0[1-5]a?-(?:pair|home|result|tasks|voice|network|device)\.png',p.name):
            items.add(p.relative_to(root).as_posix())
for s in sorted(items):
    p=root/s
    assert p.resolve()==p and p.is_file() and '..' not in s
    assert not re.search(r'(^|/)(\.local|\.private|node_modules|\.git/|\.env|\.codex|\.cache|__pycache__)|[.](?:key|sqlite|token|log|pem|secret|p12|jks|dpapi|keystore)$',s,re.I)
    if p.suffix in ('.md','.html'):
        content=p.read_text('utf8')
        for url in re.findall(r'(?:\]\(|(?:href|src)=")([^"\)\s]+)',content):
            if ':' in url or url.startswith(('#','/')):continue
            target=(p.parent/url.split('#')[0]).resolve().relative_to(root).as_posix()
            assert target in items,(s,target)
temp=out.with_suffix('.verified.zip')
with ZipFile(temp,'w',compression=ZIP_DEFLATED,compresslevel=6) as z:
    for s in sorted(items):z.write(root/s,s)
with ZipFile(temp) as z:
    assert z.testzip() is None and set(z.namelist())==items
    assert all(z.read(s)==(root/s).read_bytes() for s in items)
temp.replace(out)
print(len(items),'verified files',out.stat().st_size,'bytes')
print('APK',digest)
print('ZIP',sha256(out.read_bytes()).hexdigest())
