# python3 装到本期.py <这条视频的文件夹> [风格文件夹名 …]   把底座装到 <文件夹>/动画/kit/，写了风格名就把那套一起拷进 动画/
import shutil,sys; from pathlib import Path
if len(sys.argv)<2: sys.exit('用法：python3 装到本期.py <这条视频的文件夹> [D-蓝白立体纸|G-浅灰展台|H-白底圆角卡片|I-新纸剪报 …]')
S=Path(__file__).resolve().parent; 技能=S.parent.parent; T=Path(sys.argv[1]).expanduser().resolve()/'动画'; (T/'kit').mkdir(parents=True,exist_ok=True)
for f in S.iterdir():
    if f.name in ('README.md','装到本期.py','__pycache__') or f.name.startswith('样例-'): continue
    shutil.copytree(f,T/'kit'/f.name,dirs_exist_ok=True) if f.is_dir() else shutil.copy(f,T/'kit'/f.name)
(T/'kit/技能位置.txt').write_text(str(技能),encoding='utf8'); print('底座装好了：',T/'kit')
ip_src=技能/'assets/ip'
if ip_src.is_dir():
    if (T/'ip').exists(): print('IP 库已经有了，没动：',T/'ip')
    else: shutil.copytree(ip_src,T/'ip'); print('IP 库拷好了：',T/'ip')
for 名 in sys.argv[2:]:
    q=技能/'assets/looks'/名
    if not q.is_dir(): sys.exit('没有这套风格：'+名)
    if (T/名).exists(): print('已经有了，没动：',T/名); continue
    shutil.copytree(q,T/名); print('风格拷好了：',T/名)
