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
ap.add_argument('--spp', type=int, default=128); ap.add_argument('--alpha', action='store_true'); ap.add_argument('--bg', default='navy')
ap.add_argument('--pose', default='hero'); ap.add_argument('--start', type=int, default=0); ap.add_argument('--end', type=int, default=144)
ap.add_argument('--yaw', type=float, default=0); ap.add_argument('--fur', type=float, default=1.0)
ap.add_argument('--skin', default='red'); ap.add_argument('--glasses', action=argparse.BooleanOptionalAction, default=True)
A = ap.parse_args()

def lin(h, a=1.0):
    c = [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (a,)
LILAC, PINK, LID = {'red': ('#E8605A', '#FFF2D2', '#A81F1C'), 'navy': ('#6A97B6', '#FFF2D2', '#21465F'), 'lilac': ('#E7DAEA', '#FFECEC', '#A78FB6')}[A.skin]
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
M_BLACK = mat('Eye Gloss', '#08070C', .12, coat=1.); M_WHITE = mat('Eye Light', '#FFFFFF', .3); M_SMILE = mat('Smile', '#120D16', .4)
next(n for n in M_WHITE.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Color'].default_value = (1, 1, 1, 1)
next(n for n in M_WHITE.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Emission Strength'].default_value = .7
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
    r -= .55 * d * min(1, phi / .15); r += .055*math.exp(-((phi - 1.95)/.42)**2) + off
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
NB = 9
def leg_path(k):
    L, r0, z0, z1, rb, rt = 1.78, .48, .46, .44, .335, .125
    d = Vector((math.sin(math.radians(AZ[k])), -math.cos(math.radians(AZ[k])), 0))
    def c(u): return d * (r0 + L*u) + Vector((0, 0, z0 + (z1 - z0) * (u*u*(3-2*u))))
    def rad(u):
        r = rb + (rt - rb) * u**1.15 + .02 * math.sin(math.pi*u)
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
NR, NS = 110, 56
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
EY = .03; eyes = []; EA = .47
for s, n in ((-1, 'R'), (1, 'L')):
    e = patch(f'Eye_{n}', s*EA, EY, .185, .245, .060, M_BLACK)
    g = patch(f'EyeLight_{n}', s*EA + .05, EY + .095, .062, .070, .014, M_WHITE, 0, .058)
    g2 = patch(f'EyeLight2_{n}', s*EA - .06, EY - .11, .028, .030, .010, M_WHITE, 0, .054)
    for q in (g, g2): q.parent = e; q.location = q.location - e.location
    eyes.append(e)
# smile: a stitched cord along the dome
V = []; ns, nt_ = 60, 14
pts = [head_pt(-.17 + .34*i/(ns-1), math.pi/2 + .235 + .10*math.sin(math.pi*i/(ns-1))**.8 - .075*(i/(ns-1))**2, .046) for i in range(ns)]
for i, p in enumerate(pts):
    t = (pts[min(i+1, ns-1)] - pts[max(i-1, 0)]).normalized(); n = (p - head_c).normalized(); b = t.cross(n)
    e = min(i, ns-1-i)/4; r = .026 * math.sqrt(max(0.02, 1 - max(0, 1-e)**2))
    V += [p + n*math.cos(2*math.pi*j/nt_)*r*.8 + b*math.sin(2*math.pi*j/nt_)*r for j in range(nt_)]
smile = mesh('Smile', V, grid_faces(ns, nt_) + [tuple(range(nt_)), tuple((ns-1)*nt_+j for j in range(nt_))[::-1]], [M_SMILE])

# ---------- 3D cinema glasses (red / blue lenses in the logo colours) ----------
glasses = []
def glass_mat(name, c):
    m = mat(name, c, .06, coat=1.); b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Alpha'].default_value = .72; return m
if A.glasses:
    M_F = mat('Glasses Frame', '#FFF6E2', .28, coat=.6); GZ = EY + .035; OFF = .125
    def sp(a, z, off): phi = math.pi/2 - z; return head_pt(a/max(.3, math.sin(phi)), phi, off)
    def se(t, n=4.): c, q = math.cos(t), math.sin(t); return math.copysign(abs(c)**(2/n), c), math.copysign(abs(q)**(2/n), q)
    for sg, nm, col in ((-1, 'Red', '#E0201C'), (1, 'Blue', '#1F6FB0')):
        W, H, n, m_ = .335, .265, 96, 12; V = []
        for i in range(m_):                       # frame: rounded section swept round a soft rectangle
            q = 2*math.pi*i/m_
            for j in range(n):
                x, z = se(2*math.pi*j/n); k = 1 + .115*math.cos(q)
                V.append(sp(sg*.42 + W*.88*x*k, GZ + (H*.86*z*k)*(1 + .06*sg*x), OFF + .034*math.sin(q)))
        F = [(i*n+j, i*n+(j+1) % n, ((i+1) % m_)*n+(j+1) % n, ((i+1) % m_)*n+j) for i in range(m_) for j in range(n)]
        glasses.append(mesh('Frame'+nm, V, F, [M_F]))
        V = [sp(sg*.42 + W*.86*k*se(2*math.pi*j/n)[0], GZ + H*.84*k*se(2*math.pi*j/n)[1], OFF + .01) for k in np.linspace(.01, 1, 10) for j in range(n)]
        glasses.append(mesh('Lens'+nm, V, grid_faces(10, n), [glass_mat('Lens '+nm, col)]))
        V = []; na = 40                             # temple arm hugging the head
        for i in range(na):
            a = sg*(.76 + 1.0*i/(na-1)); c = sp(a*.94, GZ + .08, OFF - .03*(i/(na-1))); nn = Vector((c.x, c.y, 0)).normalized(); e = math.sqrt(max(.02, 1 - max(0, 1 - min(i, na-1-i)/3)**2))
            V += [c + nn*math.cos(2*math.pi*j/12)*.026*e + Vector((0, 0, math.sin(2*math.pi*j/12)*.055*e)) for j in range(12)]
        glasses.append(mesh('Temple'+nm, V, grid_faces(na, 12) + [tuple(range(12)), tuple((na-1)*12+j for j in range(12))[::-1]], [M_F]))
    V = []
    for i in range(16):
        c = sp(-.15 + .30*i/15, GZ + .09 + .02*math.sin(math.pi*i/15), OFF)
        V += [c + Vector((0, math.cos(2*math.pi*j/12)*.032, math.sin(2*math.pi*j/12)*.045)) for j in range(12)]
    glasses.append(mesh('Bridge', V, grid_faces(16, 12), [M_F]))
    for g in glasses:
        bpy.context.view_layer.objects.active = g; bpy.ops.object.select_all(action='DESELECT'); g.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')

# ---------- attach to the rig ----------
bpy.context.view_layer.update()
def to_bone(o, bone):
    w = o.matrix_world.copy(); o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bone; bpy.context.view_layer.update(); o.matrix_world = w; bpy.context.view_layer.update()
for o in (head, smile, *eyes, *glasses): to_bone(o, 'head')
to_bone(base, 'root')
PB = rig.pose.bones
for b in PB: b.rotation_mode = 'XYZ'

# ---------- poses: the mascot always floats, tentacles hang and drift ----------
FLOAT = 1.32; QP = None
def ez(x): x = min(max(x, 0), 1); return x*x*(3-2*x)
def bend(nm, lift, swing=(0,)*NB):
    for i in range(NB): PB[f'{nm}_{i}'].rotation_euler = (math.radians(lift[i]), 0, math.radians(swing[i]))
WAVE = (-10, -2, 8, 14, 18, 20, 18, 14, 10); ZERO = (0,)*NB
def drift(k, t):
    """tentacle k at time t (s); 2 s swim cycle, the motion travels from the body to the tip"""
    w = 2*math.pi*t/2; ph = k*2.4
    lift, swing = [], []
    for i in range(NB):
        x = i/(NB-1); base = np.interp(x, (0, .3, .55, .8, 1), (-15, -14, -3, 17, 27))
        lift.append(base + (3 + 2.5*x)*math.sin(w - 3*x) + 5*x*math.sin(w - 3.2*x + ph)); swing.append(5*x*math.sin(w - 2.8*x + ph*1.7) + 5*x*math.sin(ph))
    return lift, swing
def mix(a, b, u): return [x*(1-u) + y*u for x, y in zip(a, b)]
def body(t, R=0., L=0., yaw=0., wag=0., roll=0., pitch=0., trail=0., press=0.):
    """R / L: how far the right / left arm is raised (0..1)"""
    for k in range(8):
        lift, sw = drift(k, t); u = R if ARMS.get(k) == 'R' else L if ARMS.get(k) == 'L' else 0
        up = [a + d*wag for a, d in zip(WAVE, (1, 3, 4, 6, 7, 7, 7, 6, 5))]
        lo = [a*(1 - .6*abs(trail)) - trail*x for a, x in zip(lift, (22, 20, 12, 6, 0, -4, -6, -4, 0))]      # tentacles stream behind when it swims up
        bend(LEGN[k], mix(lo, up, u), mix(sw, ZERO, u))
    w = 2*math.pi*t/2; sq = .028*math.sin(w - .5) + .10*trail - .09*press
    PB['head'].scale = (1 - sq*.7, 1 + sq, 1 - sq*.7); PB['head'].rotation_euler = (0, 0, 0)
    PB['root'].location = (0, FLOAT + .085*math.sin(w), 0)
    PB['root'].rotation_mode = 'QUATERNION'
    PB['root'].rotation_quaternion = (Matrix.Rotation(math.radians(roll), 4, 'Z') @ Matrix.Rotation(math.radians(pitch), 4, 'X') @ Matrix.Rotation(math.radians(yaw), 4, 'Y')).to_quaternion()
    q = PB['root'].rotation_quaternion; global QP
    if QP is not None and q.dot(QP) < 0: PB['root'].rotation_quaternion = -q      # keep the turn continuous
    QP = PB['root'].rotation_quaternion.copy()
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
    """one hair system per colour; vertex weights blend lilac, pink and the blush on the cheeks"""
    head.data.materials.append(mat('Eyelid', LID, .95, .3, .4, 60))
    def ang(v): return math.atan2(v.x, -v.y), math.asin(max(-1, min(1, (v.z-HZ)/(.95 if v.z > HZ else .90))))
    def in_eye(v, k=1.): a, z = ang(v); return abs(a) < 1.1 and v.y < 0 and ((abs(a)-EA)/(.198*k))**2 + ((z-EY)/(.256*k))**2 < 1
    def system(o, name, w, n, slot):
        g = o.vertex_groups.new(name=name)
        for i, x in w.items(): g.add([i], x, 'REPLACE')
        fur(o, n, .0185); ps = o.particle_systems[-1]; ps.vertex_group_density = name; ps.settings.material = slot; ps.seed = slot
    for o in [head] + legs:
        me = o.data; il = {}; ip = {}
        for p in me.polygons:
            for q in p.vertices: (ip if p.material_index == 1 else il)[q] = 1.
        both = set(il) & set(ip)
        for q in both: il[q] = ip[q] = .5
        if o is head:
            for q in list(il):
                v = me.vertices[q].co; a, z = ang(v)
                if in_eye(v, .93) or (v.y < 0 and abs(a) < .195 and abs(z + .235 + .10*max(0, math.cos(a/.17*math.pi/2))**.8 - .075*((a+.17)/.34)**2) < .04): il.pop(q)
            for q in me.polygons:
                if in_eye(q.center, .97): q.material_index = 2
            system(o, 'furL', il, 430000, 1); system(o, 'furP', ip, 30000, 2)
        else:
            system(o, 'furL', il, 62000, 1); system(o, 'furP', ip, 62000, 2)

# ---------- stage ----------
def stage(bg):
    if not A.alpha:
        m = bpy.data.materials.new('Backdrop'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new
        out, em, ramp, ma, ge = N('ShaderNodeOutputMaterial'), N('ShaderNodeEmission'), N('ShaderNodeValToRGB'), N('ShaderNodeVectorMath'), N('ShaderNodeNewGeometry')
        ma.operation = 'DISTANCE'; ma.inputs[1].default_value = (0, 7, 2.3); mr = N('ShaderNodeMapRange'); mr.inputs['From Max'].default_value = 7.2
        c = {'navy': ('#4C86AE', NAVY, '#0F2230'), 'cream': ('#FFFDF8', CREAM, '#DCCFBC'), 'red': ('#E8524C', RED, '#6E1614'), 'sand': ('#F6E2B4', SAND, '#A98847')}[bg]
        ramp.color_ramp.interpolation = 'EASE'; e = ramp.color_ramp.elements; e[0].color = lin(c[0]); e[1].color = lin(c[2]); e.new(.5).color = lin(c[1])
        L = nt.links.new; L(ge.outputs['Position'], ma.inputs[0]); L(ma.outputs['Value'], mr.inputs['Value']); L(mr.outputs[0], ramp.inputs[0]); L(ramp.outputs[0], em.inputs[0]); L(em.outputs[0], out.inputs[0])
        o = mesh('Backdrop', [(-20, 7, -14), (20, 7, -14), (20, 7, 18), (-20, 7, 18)], [(0, 1, 2, 3)], [m]); o.visible_diffuse = False; o.visible_glossy = False
    w = bpy.data.worlds.new('W'); S.world = w; w.use_nodes = True
    b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = lin('#EAF0FF'); b.inputs[1].default_value = .28
    def area(loc, size, e, col, tgt=(0, 0, 2.0)):
        l = bpy.data.lights.new('L', 'AREA'); l.energy = e; l.size = size; l.color = lin(col)[:3]; o = bpy.data.objects.new('L', l); COL.objects.link(o)
        o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    area((-3.2, -5.0, 5.0), 2.4, 430, '#FFF6EE'); area((4.2, -4.6, 1.6), 3.5, 120, '#DCE6FF'); area((0, -3.2, -2.2), 3, 60, '#FFD9E4')
    area((3.6, 3.4, 4.6), 1.8, 900, '#FFD9B0'); area((-3.8, 3.2, 3.2), 1.8, 700, '#A9C9FF'); area((0, 2.6, 6.2), 2, 420, '#FFFFFF')
def camera(name):
    P = {'hero': ((.3, -10.6, 2.0), (.02, 0, 2.02), 71), 
         'sq': ((0, -11, 2.1), (0, 0, 1.98), 78)}[name]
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
def intro(t):
    """intro reel take (5.4 s): swims up, waves hello, gathers itself and swims off. The travel itself is added in intro.py"""
    up = ez((t-1.05)/.55)*(1-ez((t-3.75)/.5)); w = math.sin((t-1.45)*2*math.pi*1.7)*ez((t-1.4)/.25)*(1-ez((t-3.55)/.3))
    tr = (1-ez((t-.55)/.85)) + ez((t-4.55)/.3); pr = math.sin(math.pi*min(max((t-4.1)/.55, 0), 1))
    body(t+.3, R=up, yaw=-24*(1-ez((t-.2)/1.2)) + 5*math.sin(2*math.pi*t/5), wag=w, roll=5*up - 6*(1-ez((t-.2)/1.2)), pitch=-3*up - 8*ez((t-4.5)/.4) + 5*pr, trail=tr, press=pr)
    bl = sum(max(0, 1-abs(t-c)/.09) for c in (1.6, 3.1, 4.3))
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
elif A.mode == 'intro':      # 30 fps transparent frames for intro.py
    os.makedirs(A.out, exist_ok=True); A.alpha = True; split_fur(); stage(A.bg); camera('sq'); setup()
    for f in range(A.start, A.end):
        p = os.path.join(os.path.abspath(A.out), f'{f:04d}.png')
        if os.path.exists(p): continue
        intro(f/30); S.render.filepath = p; bpy.ops.render.render(write_still=True)
elif A.mode == 'export':
    os.makedirs(A.out, exist_ok=True); key_all()
    S.frame_set(0)
    # the fur deepens the colour in renders; the fur-free GLB gets the logo colours directly
    def base(m): return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color']
    base(M_L).default_value = lin({'red': RED, 'navy': NAVY, 'lilac': '#B79AC8'}[A.skin]); base(M_P).default_value = lin('#F0DDB0')
    bpy.ops.export_scene.gltf(filepath=os.path.join(os.path.abspath(A.out), 'TFS_Mascot.glb'), export_apply=False, export_animations=True, export_animation_mode='SCENE', export_yup=True)
    base(M_L).default_value = lin(LILAC); base(M_P).default_value = lin(PINK)
    split_fur(); stage(A.bg); camera('sq'); setup(); bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(A.out), 'TFS_Mascot.blend'), compress=True)
