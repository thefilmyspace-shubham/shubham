import json, os, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont
P=os.path.dirname(os.path.abspath(__file__)); D=P+'/capcut/CentralBajaj_N160SS'
d=json.load(open(D+'/draft_content.json'))
mat={m['id']:m for k in ('videos','audios') for m in d['materials'][k]}
def name(seg):
    m=mat[seg['material_id']]; return os.path.basename(m['path'])
def rng(seg):
    r=seg['target_timerange']; return r['start']/1e6,(r['start']+r['duration'])/1e6
vt=[t for t in d['tracks'] if t['type']=='video']; at=[t for t in d['tracks'] if t['type']=='audio']
order=['BG A','BG B']+[f'A layer {i:02d}' for i in range(1,11)]+[f'B layer {i:02d}' for i in range(1,9)]
vt=sorted(vt,key=lambda t:order.index(t['name']))
W,H=2560,1440; S=1
img=Image.new('RGB',(W,H),(29,29,29)); dr=ImageDraw.Draw(img)
F=lambda s,b=False: ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-%s.otf'%('SemiBold' if b else 'Regular'),s)
f11,f12,f13,f14,fb=F(15),F(16),F(17),F(18,True),F(34)
# panel header
dr.rectangle([0,0,W,44],fill=(35,35,35)); dr.line([0,44,W,44],fill=(20,20,20),width=2)
dr.text((16,12),'×',font=f14,fill=(150,150,150))
dr.text((44,11),'CentralBajaj_PulsarN160SS_Features',font=f14,fill=(225,225,225))
tw=dr.textlength('CentralBajaj_PulsarN160SS_Features',font=f14); dr.text((60+tw,12),'≡',font=f14,fill=(150,150,150))
dr.line([36,43,72+tw,43],fill=(60,130,230),width=3)
# timecode + tools
TC_Y=52; ph=7.6
fr=int(round((ph%1)*60)); tc='00:00:%02d:%02d'%(int(ph),fr)
dr.text((18,TC_Y+4),tc,font=fb,fill=(78,155,255))
for i,ic in enumerate(['⌁','⊓','◆','⚑','🔧']):
    pass
HDR=300; T0,T1=0.0,54.0; X0,X1=HDR,W-40
def X(t): return X0+(t-T0)/(T1-T0)*(X1-X0)
# ruler
RY=100; dr.rectangle([X0,RY,W,RY+38],fill=(36,36,36))
for s in np.arange(0,54.01,0.5):
    x=X(s); big=abs(s-round(s/4)*4)<1e-6
    dr.line([x,RY+(14 if big else 27),x,RY+38],fill=(120,120,120),width=1)
    if big: dr.text((x+4,RY+2),'00:00:%02d:00'%int(s),font=f11,fill=(150,150,150))
# work area bar
dr.rectangle([X(0),RY+34,X(53),RY+38],fill=(95,95,95))
# tracks layout
TOP=RY+44; vh=28; nV=len(vt)
ah={'VO':66,'Music':66}; 
y=TOP
rows=[]
for i,t in enumerate(reversed(vt)):   # V20 on top
    rows.append(('V%d'%(nV-i),t,vh)); 
mid_gap=10
arows=[('A%d'%(i+1),t,ah.get(t['name'],34)) for i,t in enumerate(at)]
total=sum(r[2]+2 for r in rows)+mid_gap+sum(r[2]+2 for r in arows)
# header column + lanes
def header(y,h,lab,tname,isv):
    dr.rectangle([0,y,HDR-4,y+h],fill=(43,43,43))
    # source patch / target
    col=(60,130,230) if lab in ('V1','A1') else (70,70,70)
    dr.rounded_rectangle([8,y+4,40,y+h-4],3,fill=col if lab in('V1','A1') else None,outline=(90,90,90))
    dr.text((14,y+h/2-9),lab,font=f12,fill=(235,235,235) if lab in('V1','A1') else (170,170,170))
    dr.rounded_rectangle([48,y+4,84,y+h-4],3,fill=(60,130,230) if lab in('V1','A1') else (52,52,52))
    dr.text((55,y+h/2-9),lab,font=f12,fill=(255,255,255) if lab in('V1','A1') else (170,170,170))
    xs=96
    # lock (padlock), sync, eye / mute-solo drawn as simple glyphs
    cy=y+h/2
    dr.rounded_rectangle([xs,cy-3,xs+11,cy+6],2,outline=(140,140,140)); dr.arc([xs+2,cy-9,xs+9,cy+1],180,360,fill=(140,140,140)); xs+=24
    dr.rectangle([xs,cy-6,xs+12,cy+6],outline=(140,140,140)); dr.line([xs+3,cy,xs+9,cy],fill=(140,140,140)); xs+=24
    if isv:
        dr.ellipse([xs,cy-5,xs+16,cy+5],outline=(150,150,150)); dr.ellipse([xs+5,cy-3,xs+11,cy+3],fill=(150,150,150)); xs+=26
    else:
        for k in 'MS': dr.text((xs,cy-9),k,font=f13,fill=(150,150,150)); xs+=22
    dr.text((xs+6,y+h/2-9),tname,font=f12,fill=(190,190,190))
y=TOP
lane={}
for lab,t,h in rows:
    header(y,h,lab,t['name'],True); dr.rectangle([HDR,y,W,y+h],fill=(30,30,30)); lane[t['name']]=(y,h); y+=h+2
dr.rectangle([0,y,W,y+mid_gap-2],fill=(24,24,24)); y+=mid_gap
for lab,t,h in arows:
    header(y,h,lab,t['name'],False); dr.rectangle([HDR,y,W,y+h],fill=(30,30,30)); lane[t['name']]=(y,h); y+=h+2
# audio waveform helper
cache={}
def wave(path):
    if path not in cache:
        raw=subprocess.run(['ffmpeg','-v','error','-i',path,'-ac','1','-ar','8000','-f','f32le','-'],capture_output=True).stdout
        cache[path]=np.abs(np.frombuffer(raw,np.float32))
    return cache[path]
LAV=(169,140,214); LAVd=(130,104,175); AQ=(52,158,128); AQd=(36,118,95); SFX=(205,160,70); SFXd=(160,122,48)
kf={}
for t in d['tracks']:
    for s in t['segments']:
        kf[s['id']]=bool(s.get('common_keyframes'))
for t in vt+at:
    y0,h=lane[t['name']]
    isv=t['type']=='video'
    for s in t['segments']:
        a,b=rng(s); xa,xb=X(a),X(b)
        if xb-xa<2: xb=xa+2
        if isv: c,cd=LAV,LAVd
        elif t['name'].startswith('SFX'): c,cd=SFX,SFXd
        else: c,cd=AQ,AQd
        dr.rectangle([xa,y0+1,xb-1,y0+h-1],fill=c); dr.rectangle([xa,y0+1,xb-1,y0+h-1],outline=cd)
        if isv:
            if kf[s['id']] and xb-xa>30:
                dr.rounded_rectangle([xa+3,y0+6,xa+22,y0+h-6],2,fill=(225,200,70)); dr.text((xa+5,y0+h/2-9),'fx',font=f11,fill=(40,30,0))
                tx=xa+26
            else: tx=xa+4
            nm=name(s)
            if xb-tx>20:
                while nm and dr.textlength(nm,font=f11)>xb-tx-4: nm=nm[:-1]
                dr.text((tx,y0+h/2-9),nm,font=f11,fill=(30,20,50))
        else:
            m=mat[s['material_id']]; w=wave(m['path'].replace('__MEDIA_DIR__',D+'/media'))
            src0=s['source_timerange']['start']/1e6
            pk=w.max()+1e-6; vol=1.0
            n=int(xb-xa); mid=y0+h/2+(6 if h>40 else 0)
            amp=(h-22)/2 if h>40 else (h-6)/2
            for i in range(max(n,0)):
                t0=src0+i/(X1-X0)*(T1-T0); t1=t0+(T1-T0)/(X1-X0)
                seg=w[int(t0*8000):int(t1*8000)+1]
                v=float(seg.max()/pk) if len(seg) else 0
                if t['name']=='Music':
                    pass
                v=v**0.7*amp
                dr.line([xa+i,mid-v,xa+i,mid+v],fill=(20,70,55) if c==AQ else (110,80,20))
            if h>40: dr.text((xa+6,y0+3),os.path.basename(m['path']),font=f11,fill=(15,45,35))
            if t['name']=='Music':
                # ducking (volume keyframes) as the yellow rubber band
                kfs=[]
                for k in s.get('common_keyframes',[]):
                    for p in k['keyframe_list']: kfs.append((p['time_offset']/1e6,p['values'][0]))
                kfs.sort()
                if kfs:
                    vmax=max(v for _,v in kfs)
                    pts=[(X(a+tt),y0+h-6-(v/vmax)*(h-14)) for tt,v in kfs]
                    dr.line(pts,fill=(235,205,60),width=2)
# playhead
xp=X(ph); dr.polygon([(xp-8,RY+2),(xp+8,RY+2),(xp+8,RY+18),(xp,RY+28),(xp-8,RY+18)],fill=(60,130,230))
dr.line([xp,RY+28,xp,y],fill=(60,130,230),width=2)
# right vertical scroll + bottom zoom bar
dr.rectangle([W-30,TOP,W-20,y],fill=(40,40,40)); dr.rounded_rectangle([W-29,TOP+10,W-21,TOP+(y-TOP)*0.6],4,fill=(80,80,80))
dr.rectangle([HDR,y+6,W-40,y+20],fill=(40,40,40)); dr.rounded_rectangle([HDR+4,y+8,W-44,y+18],5,fill=(80,80,80))
img=img.crop((0,0,W,min(H,y+30)))
img.save(P+'/exports/timeline_premiere_style.png'); print(img.size, y)
