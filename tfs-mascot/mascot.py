"""TFS octopus mascot: builds, rigs, poses and renders the character in Blender (pip install bpy).
python3 mascot.py still  OUT.png [--cam hero|sq] [--yaw DEG] [--w 1080 --h 1350] [--spp 128] [--alpha] [--bg cream|navy] [--pose hero|swim|cheer]
python3 mascot.py anim   OUT_DIR [--start 0 --end 144] [--w 1080 --h 1080] [--spp 24]
python3 mascot.py export OUT_DIR            # .blend + .glb
"""
import bpy, sys, os, math, argparse, random
import numpy as np
from mathutils import Vector, Matrix, noise
HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('mode'); ap.add_argument('out')
ap.add_argument('--cam', default='hero'); ap.add_argument('--w', type=int, default=1080); ap.add_argument('--h', type=int, default=1350)
ap.add_argument('--spp', type=int, default=128); ap.add_argument('--alpha', action='store_true'); ap.add_argument('--bg', default='cream')
ap.add_argument('--pose', default='hero'); ap.add_argument('--start', type=int, default=0); ap.add_argument('--end', type=int, default=144)
ap.add_argument('--yaw', type=float, default=0); ap.add_argument('--fur', type=float, default=1.0)
A = ap.parse_args()

def lin(h, a=1.0):
    c = [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (a,)
LILAC, PINK = '#E7DAEA', '#FFECEC'
NAVY, RED, SAND, CREAM = '#28516F', '#C92F2A', '#E4C584', '#F2EDE4'

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; COL = S.collection

# ---------- materials ----------
def mat(name, hexc, rough=.8, sheen=0., bump=0., scale=60, metal=0., coat=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = lin(hexc); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal; b.inputs['Coat Weight'].default_value = coat
    if sheen:
        b.inputs['Sheen Weight'].default_value = sheen; b.inputs['Sheen Roughness'].default_value = .45
        b.inputs['Sheen Tint'].default_value = lin(hexc)
    if bump:
        co = nt.nodes.new('ShaderNodeTexCoord'); n = nt.nodes.new('ShaderNodeTexNoise'); bu = nt.nodes.new('ShaderNodeBump')
        n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 4
        bu.inputs['Strength'].default_value = bump; bu.inputs['Distance'].default_value = .02
        nt.links.new(co.outputs['Object'], n.inputs['Vector']); nt.links.new(n.outputs[0], bu.inputs['Height']); nt.links.new(bu.outputs[0], b.inputs['Normal'])
    return m
M_L = mat('Plush Lilac', LILAC, .9, .5, .35, 45); M_P = mat('Plush Pink', PINK, .9, .5, .35, 45)
M_BLACK = mat('Embroidery Black', '#0C0B10', .42, .25); M_WHITE = mat('Embroidery White', '#FFFFFF', .5)
def mesh(name, V, F, mats, mi=None, smooth=True, uv=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], F); me.update()
    for m in mats: me.materials.append(m)
    if mi is not None: me.polygons.foreach_set('material_index', mi)
    me.polygons.foreach_set('use_smooth', [smooth] * len(me.polygons))
    if uv:
        l = me.uv_layers.new(name='UVMap')
        for i, u in enumerate(uv): l.data[i].uv = u
    o = bpy.data.objects.new(name, me); COL.objects.link(o); return o

def grid_faces(nu, nv, wrap=True):
    F = []
    for i in range(nu - 1):
        for j in range(nv if wrap else nv - 1):
            k = (j + 1) % nv; F.append((i*nv+j, i*nv+k, (i+1)*nv+k, (i+1)*nv+j))
    return F

# ---------- head (plush dome with sewn panel seams) ----------
HZ = .98
SEAMS = [math.radians(a) for a in (52, -52, 128, -128)]
def head_pt(a, phi, off=0.):
    """a: azimuth from the front, phi: 0 at the crown to pi at the bottom"""
    r = 1.0; d = 0
    for s in SEAMS:
        da = abs((a - s + math.pi) % (2*math.pi) - math.pi) * max(math.sin(phi), .12)
        d += math.exp(-(da / .020) ** 2) * .022 - math.exp(-(da / .09) ** 2) * -.006
    r -= d * min(1, phi / .15); r += off
    x, y, z = math.sin(phi)*math.sin(a)*r, -math.sin(phi)*math.cos(a)*r, math.cos(phi)*r
    z *= .95 if z > 0 else .90
    if z < -.45: z = -.45 + (z + .45) * .45
    return Vector((x, y, HZ + z))
NU, NV = 150, 360
V = [head_pt(2*math.pi*j/NV, .004 + (math.pi-.008)*i/(NU-1)) for i in range(NU) for j in range(NV)]
F = grid_faces(NU, NV) + [tuple(range(NV))[::-1], tuple((NU-1)*NV + j for j in range(NV))]
mi = [1 if (i // NV) > NU*.80 else 0 for i in range((NU-1)*NV)] + [0, 1]
F = [f[::-1] for f in F]
head = mesh('Head', V, F, [M_L, M_P, mat('Eyelid', '#A78FB6', .95, .3, .4, 60)], mi)
head_c = Vector((0, 0, HZ))

# pink octagon under the body, as on the toy
base = mesh('Underside', [Vector((.74*rr*math.sin(2*math.pi*j/64), -.74*rr*math.cos(2*math.pi*j/64), .20 - .09*math.sqrt(max(0, 1-rr*rr))))
            for rr in np.linspace(.01, 1, 14) for j in range(64)], grid_faces(14, 64) + [tuple(range(64))[::-1]], [M_P])

# ---------- tentacles ----------
AZ = [22.5 + 45*k for k in range(8)]
ARMS = {1: 'R', 6: 'L'}          # +67.5 deg = viewer right (waves), -67.5 deg = viewer left (clapper)
NB = 5
def leg_path(k):
    L, r0, z0, z1, rb, rt = 1.32, .50, .44, .40, .30, .195
    d = Vector((math.sin(math.radians(AZ[k])), -math.cos(math.radians(AZ[k])), 0))
    def c(u): return d * (r0 + L*u) + Vector((0, 0, z0 + (z1 - z0) * (u*u*(3-2*u))))
    def rad(u):
        r = rb + (rt - rb) * u + .025 * math.sin(math.pi*u)
        e = 1 - rt / L * 1.0
        if u > e: r *= math.sqrt(max(0, 1 - ((u - e) / (1 - e)) ** 2))
        return r
    return c, rad, d, L
arm_d = bpy.data.armatures.new('MascotRig'); rig = bpy.data.objects.new('MascotRig', arm_d); COL.objects.link(rig)
bpy.context.view_layer.objects.active = rig; rig.select_set(True); bpy.ops.object.mode_set(mode='EDIT')
eb = arm_d.edit_bones
root = eb.new('root'); root.head = (0, 0, 0); root.tail = (0, 0, .25)
hb = eb.new('head'); hb.head = (0, 0, .35); hb.tail = (0, 0, 1.4); hb.parent = root
LEGN = []
for k in range(8):
    c, rad, d, L = leg_path(k); nm = f'arm_{ARMS[k]}' if k in ARMS else f'leg_{k}'; LEGN.append(nm); p = root
    for b in range(NB):
        e = eb.new(f'{nm}_{b}'); e.head = c(b/NB); e.tail = c((b+1)/NB); e.align_roll(Vector((0, 0, 1))); e.parent = p; e.use_connect = b > 0; p = e
bpy.ops.object.mode_set(mode='OBJECT')
legs = []
NR, NS = 72, 56
for k in range(8):
    c, rad, d, L = leg_path(k); side = Vector((-d.y, d.x, 0)); V = []
    us = [1 - (1 - i/(NR-1)) ** 1.6 for i in range(NR)]
    for u in us:
        cc, r = c(u), rad(min(u, .9995))
        for j in range(NS):
            t = 2*math.pi*j/NS
            seam = math.exp(-(math.sin(t + .22) / .07) ** 2) * .016 * min(1, r/.12)   # side seam where lilac meets pink
            rr = r - seam
            V.append(cc + side*math.cos(t)*rr*1.06 + Vector((0, 0, math.sin(t)*rr*.94)))
    F = grid_faces(NR, NS); mi = [1 if math.sin(2*math.pi*(i % NS + .5)/NS + .22) < 0 else 0 for i in range(len(F))]
    F.append(tuple((NR-1)*NS + j for j in range(NS))); mi.append(0)
    if side.cross(Vector((0, 0, 1))).dot(d) < 0: F = [f[::-1] for f in F]
    o = mesh(LEGN[k], V, F, [M_L, M_P], mi); legs.append(o)
    vg = [o.vertex_groups.new(name=f'{LEGN[k]}_{b}') for b in range(NB)]
    for i, u in enumerate(us):
        x = min(max(u*NB - .5, 0), NB - 1.0001); b = int(x); f = x - b; f = f*f*(3-2*f); idx = list(range(i*NS, i*NS+NS))
        vg[b].add(idx, 1-f, 'REPLACE')
        if b + 1 < NB: vg[b+1].add(idx, f, 'REPLACE')
    md = o.modifiers.new('Rig', 'ARMATURE'); md.object = rig; o.parent = rig

# ---------- embroidered face ----------
def patch(name, a0, z0, w, h, th, m, thread=0., col=0.):
    """satin-stitched oval that follows the dome"""
    na, nr = 96, 18; V = []
    def on(x, z, off):
        phi = math.pi/2 - z; return head_pt(a0 + x / max(.3, math.sin(phi)), phi, off)
    for i in range(nr):
        rr = i/(nr-1)
        for j in range(na):
            t = 2*math.pi*j/na; jag = 1 + (thread * (.5 + .5*math.sin(j*math.pi)) if i == nr-1 else 0)
            x, z = w*rr*math.cos(t)*jag, h*rr*math.sin(t)*jag
            V.append(on(x, z0+z, col + th*math.sqrt(max(0, 1-rr**4)) - (.02 if i == nr-1 else 0)))
    o = mesh(name, V, grid_faces(nr, na), [m]); c = on(0, z0, 0)
    for v in o.data.vertices: v.co -= c
    o.location = c; return o
def thread_bump(m, s=130):
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); co = nt.nodes.new('ShaderNodeTexCoord')
    w = nt.nodes.new('ShaderNodeTexWave'); bu = nt.nodes.new('ShaderNodeBump'); w.bands_direction = 'Z'
    w.inputs['Scale'].default_value = s/10; w.inputs['Distortion'].default_value = .6; bu.inputs['Strength'].default_value = .2; bu.inputs['Distance'].default_value = .008
    nt.links.new(co.outputs['Object'], w.inputs['Vector']); nt.links.new(w.outputs[0], bu.inputs['Height']); nt.links.new(bu.outputs[0], b.inputs['Normal'])
thread_bump(M_BLACK); thread_bump(M_WHITE, 200)
EY = .02; eyes = []; EA = .44
for s, n in ((-1, 'R'), (1, 'L')):
    e = patch(f'Eye_{n}', s*EA, EY, .172, .232, .040, M_BLACK, .03)
    g = patch(f'EyeLight_{n}', s*EA + .035, EY + .085, .056, .062, .024, M_WHITE, .03, .040)
    g2 = patch(f'EyeLight2_{n}', s*EA - .055, EY - .105, .026, .028, .016, M_WHITE, .03, .036)
    for q in (g, g2): q.parent = e; q.location = q.location - e.location
    eyes.append(e)
# smile: a stitched cord along the dome
V = []; ns, nt_ = 60, 14
pts = [head_pt(-.20 + .40*i/(ns-1), math.pi/2 + .16 + .155*math.sin(math.pi*i/(ns-1))**.8, .036) for i in range(ns)]
for i, p in enumerate(pts):
    t = (pts[min(i+1, ns-1)] - pts[max(i-1, 0)]).normalized(); n = (p - head_c).normalized(); b = t.cross(n)
    e = min(i, ns-1-i)/4; r = .030 * math.sqrt(max(0.02, 1 - max(0, 1-e)**2))
    V += [p + n*math.cos(2*math.pi*j/nt_)*r*.8 + b*math.sin(2*math.pi*j/nt_)*r for j in range(nt_)]
smile = mesh('Smile', V, grid_faces(ns, nt_) + [tuple(range(nt_)), tuple((ns-1)*nt_+j for j in range(nt_))[::-1]], [M_BLACK])

# ---------- attach to the rig ----------
bpy.context.view_layer.update()
def to_bone(o, bone):
    w = o.matrix_world.copy(); o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone; bpy.context.view_layer.update(); o.matrix_world = w; bpy.context.view_layer.update()
for o in (head, smile, *eyes): to_bone(o, 'head')
to_bone(base, 'root')
PB = rig.pose.bones
for b in PB: b.rotation_mode = 'XYZ'

# ---------- poses: the mascot always floats, tentacles hang and drift ----------
FLOAT = 1.32
def ez(x): x = min(max(x, 0), 1); return x*x*(3-2*x)
def bend(nm, lift, swing=(0,)*NB):
    for i in range(NB): PB[f'{nm}_{i}'].rotation_euler = (math.radians(lift[i]), 0, math.radians(swing[i]))
WAVE = (-8, 6, 22, 26, 22); ZERO = (0,)*NB
def drift(k, t):
    """tentacle k at time t (s); 2 s swim cycle, the motion travels from the body to the tip"""
    w = 2*math.pi*t/2; ph = k*2.4
    lift = [b + a*math.sin(w - .75*i) + c*math.sin(w - .8*i + ph) for i, (b, a, c) in enumerate(zip((-24, -20, -12, 10, 26), (5, 6, 7, 8, 9), (1, 3, 5, 8, 11)))]
    swing = [c*math.sin(w - .7*i + ph*1.7) for i, c in enumerate((1, 2, 4, 6, 7))]
    return lift, swing
def mix(a, b, u): return [x*(1-u) + y*u for x, y in zip(a, b)]
def body(t, R=0., L=0., yaw=0., wag=0., roll=0., pitch=0.):
    """R / L: how far the right / left arm is raised (0..1)"""
    for k in range(8):
        lift, sw = drift(k, t); u = R if ARMS.get(k) == 'R' else L if ARMS.get(k) == 'L' else 0
        up = [a + d*wag for a, d in zip(WAVE, (3, 6, 8, 10, 12))]
        bend(LEGN[k], mix(lift, up, u), mix(sw, ZERO, u))
    w = 2*math.pi*t/2; sq = .028*math.sin(w - .5)
    PB['head'].scale = (1 - sq*.7, 1 + sq, 1 - sq*.7); PB['head'].rotation_euler = (0, 0, 0)
    PB['root'].location = (0, FLOAT + .085*math.sin(w), 0)
    PB['root'].rotation_mode = 'QUATERNION'
    PB['root'].rotation_quaternion = (Matrix.Rotation(math.radians(roll), 4, 'Z') @ Matrix.Rotation(math.radians(pitch), 4, 'X') @ Matrix.Rotation(math.radians(yaw), 4, 'Y')).to_quaternion()
    bpy.context.view_layer.update()
POSES = {'hero': dict(t=.35, R=1, wag=.4, yaw=6, roll=5, pitch=-4), 'cheer': dict(t=1.2, R=1, L=1, wag=.6, roll=-3, pitch=-8), 'swim': dict(t=.8, yaw=-26, roll=-14, pitch=6)}
P0 = POSES[A.pose]; body(**{**P0, 'yaw': P0.get('yaw', 0) + A.yaw})

# ---------- short plush pile (render only) ----------
def fur(o, n, L):
    o.modifiers.new('Fur', 'PARTICLE_SYSTEM'); st = o.particle_systems[-1].settings
    st.type = 'HAIR'; st.count = int(n*A.fur); st.hair_length = L; st.use_advanced_hair = True; st.hair_step = 3
    st.brownian_factor = .004; st.normal_factor = .013; st.tangent_factor = 0.002; st.factor_random = .004
    st.root_radius = .22; st.tip_radius = .05; st.radius_scale = .013; st.emit_from = 'FACE'; st.use_emit_random = True; st.use_even_distribution = True
    st.child_type = 'NONE'; st.use_modifier_stack = True; st.material = 1
def split_fur():
    # hair uses one material per system, so lilac/pink pile is limited with a vertex group
    for o, n in [(head, 330000)] + [(l, 80000) for l in legs]:
        me = o.data; il = set(); ip = set(); ie = set()
        for p in me.polygons: (ip if p.material_index == 1 else il).update(p.vertices)
        if o is head:
            for q in list(il):
                v = me.vertices[q].co; a = math.atan2(v.x, -v.y); z = math.asin(max(-1, min(1, (v.z-HZ)/(.95 if v.z > HZ else .90))))
                if abs(a) < 1 and (((abs(a)-EA)/.185)**2 + ((z-EY)/.24)**2 < 1 or (abs(a) < .25 and abs(z + .16 + .155*max(0, math.cos(a/.2*math.pi/2))**.8) < .055)):
                    il.discard(q)
                    if ((abs(a)-EA)/.185)**2 + ((z-EY)/.24)**2 < 1: ie.add(q)
            for q in me.polygons:
                if sum(v in ie for v in q.vertices) >= 2: q.material_index = 2
        for nm, idx, slot, fr in (('furL', il - ip, 1, .55 if o is not head else .85), ('furP', ip - il, 2, .45 if o is not head else .1)):
            g = o.vertex_groups.new(name=nm); g.add(list(idx), 1, 'REPLACE'); fur(o, n*fr, .015)
            ps = o.particle_systems[-1]; ps.vertex_group_density = nm; ps.settings.material = slot; ps.seed = slot

# ---------- stage ----------
def stage(bg):
    if not A.alpha:
        c = {'cream': CREAM, 'navy': NAVY, 'sand': SAND, 'red': RED}[bg]; m = mat('Backdrop', c, .9)
        prof = [(-14, 0), (4, 0)] + [(4 + 3*math.sin(a), 3 - 3*math.cos(a)) for a in np.linspace(0, math.pi/2, 24)] + [(7, 14)]
        mesh('Backdrop', [Vector((x, y, z)) for y, z in prof for x in (-20, 20)], [(2*i, 2*i+1, 2*i+3, 2*i+2) for i in range(len(prof)-1)], [m])
    w = bpy.data.worlds.new('W'); S.world = w; w.use_nodes = True
    b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = lin('#FFFCF8'); b.inputs[1].default_value = .42
    def area(loc, size, e, col, tgt=(0, 0, 2.0)):
        l = bpy.data.lights.new('L', 'AREA'); l.energy = e; l.size = size; l.color = lin(col)[:3]; o = bpy.data.objects.new('L', l); COL.objects.link(o)
        o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((-3.6, -4.4, 6.4), 2.6, 420, '#FFF7EE'); area((4.5, -3.6, 3.2), 4, 110, '#E4ECFF'); area((2.6, 3.2, 5.6), 2, 330, '#FFF4F6'); area((-3.4, 2.8, 4.2), 2, 170, '#FFFFFF')
def camera(name):
    P = {'hero': ((.3, -10.6, 2.0), (.1, 0, 1.95), 78), 
         'sq': ((0, -11, 2.1), (0, 0, 1.92), 74)}[name]
    cd = bpy.data.cameras.new('Cam'); cd.lens = P[2]; o = bpy.data.objects.new('Cam', cd); COL.objects.link(o); o.location = P[0]
    o.rotation_euler = (Vector(P[1]) - Vector(P[0])).to_track_quat('-Z', 'Y').to_euler(); S.camera = o; return o
def setup():
    S.render.engine = 'CYCLES'; S.cycles.samples = A.spp; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPENIMAGEDENOISE'
    S.cycles.use_adaptive_sampling = True; S.cycles.adaptive_threshold = .02; S.cycles.max_bounces = 6; S.cycles_curves.shape = 'RIBBONS'
    S.render.resolution_x = A.w; S.render.resolution_y = A.h; S.render.film_transparent = A.alpha; S.view_settings.view_transform = 'Khronos PBR Neutral'
    S.view_settings.look = 'None'; S.view_settings.exposure = .15
    S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA' if A.alpha else 'RGB'; S.render.use_persistent_data = True

# ---------- animation (24 fps, 6 s seamless loop): float, wave hello, blink, full turn ----------
NF = 144
def anim(f):
    t = f/24; up = ez((t-.15)/.55)*(1-ez((t-2.35)/.6)); w = math.sin((t-.55)*2*math.pi*1.8)*ez((t-.5)/.2)*(1-ez((t-2.2)/.3))
    u = ez((t-2.9)/2.7)
    body(t, R=up, yaw=360*u, wag=w, roll=5*up + 2*math.sin(2*math.pi*t/6) - 9*math.sin(math.pi*u), pitch=-3*up)
    bl = sum(max(0, 1-abs(t-c)/.10) for c in (.35, 1.75, 2.75, 5.75))
    for e in eyes: e.scale = Vector((ES[e.name].x, ES[e.name].y, ES[e.name].z*(1 - .9*min(bl, 1))))
    bpy.context.view_layer.update()
def key_all():
    S.render.fps = 24; S.frame_start = 0; S.frame_end = NF-1
    for f in range(NF):
        anim(f)
        for b in PB: b.keyframe_insert('rotation_quaternion' if b.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=f)
        PB['head'].keyframe_insert('scale', frame=f); PB['root'].keyframe_insert('location', frame=f)
        for e in eyes: e.keyframe_insert('scale', frame=f)
ES = {e.name: e.scale.copy() for e in eyes}

if A.mode == 'still':
    split_fur(); stage(A.bg); camera(A.cam); setup(); S.render.filepath = os.path.abspath(A.out); bpy.ops.render.render(write_still=True)
elif A.mode == 'anim':
    os.makedirs(A.out, exist_ok=True); split_fur(); stage(A.bg); camera('sq'); setup()
    key_all()
    for f in range(A.start, A.end):
        p = os.path.join(os.path.abspath(A.out), f'{f:04d}.png')
        if os.path.exists(p): continue
        S.frame_set(f); S.render.filepath = p; bpy.ops.render.render(write_still=True)
elif A.mode == 'export':
    os.makedirs(A.out, exist_ok=True); key_all()
    S.frame_set(0)
    bpy.ops.export_scene.gltf(filepath=os.path.join(os.path.abspath(A.out), 'TFS_Mascot.glb'), export_apply=False, export_animations=True, export_animation_mode='SCENE', export_yup=True)
    split_fur(); stage(A.bg); camera('hero'); setup(); bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(A.out), 'TFS_Mascot.blend'), compress=True)
