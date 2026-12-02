# Probes: what this machine can actually run

Recorded 1 December 2026 for K0.9 and K0.10. Each probe ran in a throwaway virtual environment under `/tmp`,
never in the repository's `.venv`, and nothing here was installed into the app's Python. The commands are
written out so a later reader can repeat them; the outputs are quoted as they came, and a refusal is a result.

## This machine

| Fact | Value | How it was read |
| --- | --- | --- |
| macOS | 26.5.1 (build 25F80) | `sw_vers` |
| Architecture | `x86_64` | `uname -m` |
| Compiler | Apple clang 21.0.0 (clang-2100.1.1.101), target `x86_64-apple-darwin25.5.0` | `clang --version` |
| SDK used for native builds | MacOSX15.4 | the `-isysroot` in pip's compile command |
| Python | 3.11.15 at `/usr/local/opt/python@3.11/bin/python3.11` | `python3 -V` |
| Cores and RAM | 8 cores, 16 GB | `sysctl -n hw.ncpu`, `sysctl -n hw.memsize` |

## K0.9: PyBullet

```sh
python3 -m venv /tmp/kepler-probe-pybullet
/tmp/kepler-probe-pybullet/bin/python -m pip install pybullet
```

**Result: refused, twice — no wheel, then a source build that fails.** PyPI's JSON for `pybullet` lists 220
releases; the only macOS wheels are for `cp27` and `cp36` on `macosx_10_7_x86_64` and older, so a `cp311` on
this machine falls through to the 3.2.7 sdist. The sdist build stops in the bundled zlib:

```
examples/ThirdPartyLibs/zlib/zutil.h:128:26: note: expanded from macro 'fdopen'
  #define fdopen(fd, mode) NULL /* No fdopen() */
/Library/Developer/CommandLineTools/SDKs/MacOSX15.sdk/usr/include/_stdio.h:318:7: error: expected identifier or '('
```

The bundled zlib cannot find `fdopen` for this SDK, so it defines it as a macro, and that macro then expands
inside the SDK's own declaration of `fdopen`. The compile is the first of hundreds, so the build does not get
far enough to link a module. `pip show pybullet` reports the package not installed, and `import pybullet`
raises `ModuleNotFoundError`.

**What this means.** ADR-004 made PyBullet a cut line on exactly this outcome. There is no wheel for this
platform and no source build without patching a vendored third-party library, which is not a change this
beta should make to a simulator it has not shipped. The honest options are the two the plan already names:
the panel says `second engine: coming soon` beside `solver variant, not a second engine`, and the release note repeats it, or PyBullet runs on a Kaggle CPU
image (Linux, where the manylinux wheel exists) and the cross-simulator demo moves there. K8's gate cannot
be met locally on this machine by installing the pinned wheel.

## K0.10: MuJoCo, and headless rendering

```sh
python3 -m venv /tmp/kepler-probe-mujoco
/tmp/kepler-probe-mujoco/bin/python -m pip install mujoco      # resolves 4.1.0
```

**Result: the current release does not install; the pinned 3.3.x line does.** `mujoco` 4.1.0 builds
`mujoco-core` and `mujoco-studio` from source on this platform and fails with
`RuntimeError: MUJOCO_PATH environment variable is not set`. The 3.3 line still publishes
`cp311-macosx_10_16_x86_64` wheels, so:

```sh
/tmp/kepler-probe-mujoco/bin/python -m pip install 'mujoco==3.3.7'
# Successfully installed ... mujoco-3.3.7 numpy-2.4.6
```


**The repository's own pin is 3.4.0, and it installs.** `src/shared/environment.ts` pins `mujoco==3.4.0` for
`darwin-x64` and its comment records that 3.3.7 and 3.4.0 both install. This probe confirmed 3.4.0 directly
(`pip install 'mujoco==3.4.0'` on the same venv, then `import mujoco` printed `3.4.0`). The 3.3.7 line above
was resolved only because pip had already picked 4.1.0; it is not a downgrade target and K2 must keep the
existing 3.4.0 pin.
A one-step sanity check on a free body (`<body>` with a `<joint type="free"/>`) puts `qpos[2]` at `-3.9e-05`
after one `mj_step`, so the library loads and integrates. 2,000 steps of that model take 0.005 ms per step;
the number is meaningless as a simulator benchmark (one free body, no contacts) and is recorded only as proof
that the call path works.

Rendering, with the same 320x240 offscreen scene:

| `MUJOCO_GL` | Result |
| --- | --- |
| `osmesa` | refused: `RuntimeError: invalid value for environment variable MUJOCO_GL: osmesa` |
| `egl` | refused: `RuntimeError: invalid value for environment variable MUJOCO_GL: egl` |
| `glfw` | rendered a `(240, 320, 3)` image, mean 25.34 |
| `cgl` | rendered a `(240, 320, 3)` image, mean 25.34 |
| unset (default `cgl`) | the same path; 3.3.7 imports and renders |

The refusal is the library's own platform table: `osmesa` and `egl` are Linux backends, and on Darwin
`mujoco.gl_context` accepts only `glfw` and `cgl`. So the working mode is **CGL**, the default on macOS,
with **GLFW** as the alternative; there is no software-only OSMesa path on this platform. That CGL works
from a terminal in a logged-in session is not the same as working from a launchd daemon with no window
server, which is why the packaged smoke test boots the real app rather than trusting this probe.

## What K0 hands to the later chunks

- **K2 (MuJoCo):** keep the repository's existing `mujoco==3.4.0` pin (confirmed here); do not float to 4.x on this machine and do not downgrade to 3.3.7. Rendering uses CGL and needs a
  window-server session; an offscreen render in a headless daemon is not demonstrated here.
- **K8 (PyBullet):** the cut line is live before K8 starts. Either the second engine moves to a Linux CPU
  run, or the panel says `second engine: coming soon` and the release note says it.
