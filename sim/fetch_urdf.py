#!/usr/bin/env python3
"""Fetch, pin and hash the four URDF descriptions K8 compares against their MJCF twins.

The conformance cache is the only place these files live: `.cache/conformance/urdf/<id>/` holds the
published URDF byte for byte beside its meshes, flattened, because MuJoCo's URDF importer resolves a
mesh by basename next to the model file and ignores the directory part of the URI.

Run it by hand, or from the conformance step, with the repository's interpreter:

    .venv/bin/python3 sim/fetch_urdf.py

It writes `docs/simulators-urdf.json`: one entry per model with the upstream pin, the licence, the
sha256 of the description as installed, the mesh count and combined digest, and whether MuJoCo 3.4.0
actually compiled it here. Three of the four mesh sets are 10 MB to 116 MB, so a source whose mesh
directories are empty is fetched as a description only and its load is recorded as not attempted
rather than reported as a pass.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "conformance" / "urdf"
RECORD = ROOT / "docs" / "simulators-urdf.json"

SOURCES = [
    {
        "id": "panda",
        "label": "Franka Emika Panda",
        "repo": "https://github.com/moveit/moveit_resources.git",
        "pin": "e1657c128ea61621777a041e3783c9c7c93db4ca",
        "branch": "ros2",
        "urdf": "panda_description/urdf/panda.urdf",
        "meshes": ["panda_description/meshes/visual", "panda_description/meshes/collision"],
        "licence": "Apache-2.0",
        "meshesInstalled": True,
    },
    {
        "id": "g1",
        "label": "Unitree G1",
        "repo": "https://github.com/unitreerobotics/unitree_ros.git",
        "pin": "de7f712acbe0b9dde77ca4e1c35183396c2a9b82",
        "branch": "master",
        "urdf": "robots/g1_description/g1_29dof.urdf",
        "meshes": [],
        "licence": "BSD-3-Clause",
        "meshesInstalled": False,
        "meshesNote": "the published mesh set is 116 MB; it is not installed, so this description is pinned and parsed but not compiled",
    },
    {
        "id": "stretch",
        "label": "Hello Robot Stretch",
        "repo": "https://github.com/hello-robot/stretch_urdf.git",
        "pin": "c8c6e27e1f87db126118049f22611399253cbe2b",
        "branch": "main",
        "urdf": "stretch_urdf/SE3/stretch_description_SE3_eoa_wrist_dw3_tool_sg3.urdf",
        "meshes": [],
        "licence": "BSD-3-Clause-Clear",
        "meshesInstalled": False,
        "meshesNote": "the published mesh set is 32 MB; it is not installed, so this description is pinned and parsed but not compiled",
    },
    {
        "id": "crazyflie",
        "label": "Bitcraze Crazyflie 2",
        "repo": "https://github.com/utiasDSL/gym-pybullet-drones.git",
        "pin": "781e4340fd1a83d643ae8f874b9ec0172d0a99d3",
        "branch": "main",
        "urdf": "gym_pybullet_drones/assets/cf2x.urdf",
        "meshes": [],
        "licence": "MIT",
        "meshesInstalled": True,
    },
]


def git(args: list[str], cwd: Path) -> str:
    result = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)
    if result.returncode != 0:
        raise SystemExit(f"git {' '.join(args)} failed in {cwd}: {result.stderr.strip()}")
    return result.stdout.strip()


def sync(source: dict) -> Path:
    """A pinned sparse checkout of the source, reused when it already sits on the pin."""
    directory = CACHE / source["id"] / "_src"
    directory.mkdir(parents=True, exist_ok=True)
    paths = [source["urdf"].split("/")[0], *source["meshes"]]
    if not (directory / ".git").exists():
        git(["init", "-q", "."], directory)
        git(["remote", "add", "origin", source["repo"]], directory)
    head = ""
    if (directory / ".git").exists():
        checked = subprocess.run(["git", "rev-parse", "HEAD"], cwd=directory, capture_output=True, text=True)
        head = checked.stdout.strip() if checked.returncode == 0 else ""
    if head != source["pin"]:
        git(["fetch", "--depth", "1", "origin", source["pin"]], directory)
        git(["sparse-checkout", "init", "--cone"], directory)
        git(["sparse-checkout", "set", *paths], directory)
        git(["checkout", "--force", "FETCH_HEAD"], directory)
        checked = git(["rev-parse", "HEAD"], directory)
        if checked != source["pin"]:
            raise SystemExit(f"{source['id']}: expected {source['pin']}, got {checked}")
    else:
        git(["sparse-checkout", "set", *paths], directory)
    return directory


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def install(source: dict) -> dict:
    checkout = sync(source)
    target = CACHE / source["id"]
    for stale in target.glob("*.stl"):
        stale.unlink()
    for stale in target.glob("*.STL"):
        stale.unlink()
    for stale in target.glob("*.dae"):
        stale.unlink()
    for stale in target.glob("*.obj"):
        stale.unlink()
    description = checkout / source["urdf"]
    if not description.is_file():
        raise SystemExit(f"{source['id']}: {source['urdf']} is not in the pinned tree")
    installed = target / "model.urdf"
    shutil.copyfile(description, installed)
    meshes: list[Path] = []
    for directory in source["meshes"]:
        for mesh in sorted((checkout / directory).iterdir()):
            if mesh.is_file():
                shutil.copyfile(mesh, target / mesh.name)
                meshes.append(target / mesh.name)
    entry = {
        "id": source["id"],
        "label": source["label"],
        "repo": source["repo"],
        "pin": source["pin"],
        "licence": source["licence"],
        "sourcePath": source["urdf"],
        "installedPath": str(installed.relative_to(ROOT)),
        "sha256": sha256(installed),
        "bytes": installed.stat().st_size,
        "meshFiles": len(meshes),
        "meshDigest": hashlib.sha256("".join(f"{mesh.name}:{sha256(mesh)}\n" for mesh in meshes).encode()).hexdigest() if meshes else None,
        "meshesInstalled": bool(source["meshesInstalled"]),
    }
    if "meshesNote" in source:
        entry["meshesNote"] = source["meshesNote"]
    return entry


def compile_probe(entry: dict) -> dict:
    """Whether MuJoCo 3.4.0 compiles this description here, recorded rather than assumed."""
    if not entry["meshesInstalled"]:
        return {"attempted": False, "reason": "no meshes installed, so the importer cannot resolve them"}
    try:
        import mujoco  # noqa: PLC0415 - the pin is the environment's, not this script's
    except Exception as error:  # noqa: BLE001 - a missing module is a recorded fact
        return {"attempted": False, "reason": f"mujoco is not importable: {error}"}
    try:
        model = mujoco.MjModel.from_xml_path(entry["installedPath"])
    except Exception as error:  # noqa: BLE001 - the library raises its own types
        return {"attempted": True, "compiles": False, "error": str(error)[:400], "mujoco": mujoco.__version__}
    return {
        "attempted": True,
        "compiles": True,
        "mujoco": mujoco.__version__,
        "nq": int(model.nq),
        "nv": int(model.nv),
        "nu": int(model.nu),
        "njnt": int(model.njnt),
        "nbody": int(model.nbody),
        "bodies": [model.body(index).name for index in range(model.nbody)],
        "joints": [model.joint(index).name for index in range(model.njnt)],
    }


def main() -> int:
    CACHE.mkdir(parents=True, exist_ok=True)
    entries = []
    for source in SOURCES:
        entry = install(source)
        entry["compiled"] = compile_probe(entry)
        entries.append(entry)
        compiled = entry["compiled"]
        state = "compiles" if compiled.get("compiles") else ("not attempted" if not compiled.get("attempted") else "does not compile")
        print(f"{entry['id']}: {entry['sha256']} {entry['bytes']} B, {entry['meshFiles']} meshes, {state}")
    RECORD.write_text(
        json.dumps(
            {
                "note": "Generated by sim/fetch_urdf.py. One entry per URDF description K8 compares against its MJCF twin; these are descriptions of the four published robots, not a second simulator.",
                "interpreter": sys.version.split()[0],
                "sources": entries,
            },
            indent=2,
        )
        + "\n"
    )
    print(f"wrote {RECORD.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
