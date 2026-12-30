# Octo, The Filmy Space mascot

Red plush octopus with red/blue 3D cinema glasses. Always floating, never sitting on the ground. No hat, no clapperboard, no TFS stickers on the character.
Modelled and rigged in Blender from a script (`pip install bpy`), in the logo's red, navy and sand.

```sh
python3 mascot.py still OUT.png --pose hero|cheer|swim [--alpha] [--bg navy|cream|sand|red] [--yaw DEG] --w 1620 --h 2025 --spp 64
python3 mascot.py anim   DIR            # 6 s seamless float + wave + turn loop, 24 fps
python3 mascot.py export DIR            # TFS_Mascot.blend + TFS_Mascot.glb, kept here as model/Octo.* (rig and loop included; fur only in the .blend)
```
Render one or two at a time: the fur needs about 5 GB of RAM per process.

## Intro reel (9:16, 7 s, 4K60)
```sh
python3 mascot.py intro FRAMES --start 0 --end 162 --w 1440 --h 1440 --spp 10
python3 intro_audio.py mix.wav
python3 intro.py FRAMES Octo_Intro_4K60.mp4 --audio mix.wav
```
Music and effects are synthesised in `intro_audio.py`, plus the whooshes already in `tfs-promo/film/sfx`.
