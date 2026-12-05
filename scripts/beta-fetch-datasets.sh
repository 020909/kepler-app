#!/usr/bin/env bash
# Beta: re-download the public datasets docs/beta/datasets.md was measured on (~5 GB), into ~/Desktop/kepler-refs/beta-data,
# for `pnpm beta:measure` and the beta-*-full capture scenes. Delete the folder afterwards.
D=~/Desktop/kepler-refs/beta-data; cd $D
hf() { repo=$1; rev=$2; out=$3; mkdir -p $out; curl -s "https://huggingface.co/api/datasets/$repo/tree/$rev?recursive=true" | python3 -c "import json,sys;[print(i['path']) for i in json.load(sys.stdin) if i['type']=='file']" | while read p; do mkdir -p "$out/$(dirname $p)"; curl -sL -o "$out/$p" "https://huggingface.co/datasets/$repo/resolve/$rev/$p"; done; echo "done $out"; }
hf lerobot/pusht main lerobot-v3-pusht
hf lerobot/aloha_sim_transfer_cube_human v2.1 lerobot-v21-aloha
mkdir -p aloha-hdf5 && for e in 0 1 2; do curl -sL -o aloha-hdf5/episode_$e.hdf5 "https://huggingface.co/datasets/lerobot-raw/aloha_sim_transfer_cube_human_raw/resolve/main/episode_$e.hdf5"; done; echo done aloha-hdf5
mkdir -p robomimic && curl -sL -o robomimic/lift_ph_low_dim.hdf5 http://downloads.cs.stanford.edu/downloads/rt_benchmark/lift/ph/low_dim_v141.hdf5; echo done robomimic
mkdir -p zarr && curl -sL -o zarr/pusht.zip https://diffusion-policy.cs.columbia.edu/data/training/pusht.zip && (cd zarr && unzip -q pusht.zip && rm pusht.zip); echo done zarr
mkdir -p droid_100/1.0.0 && for f in dataset_info.json features.json r2d2_faceblur-train.tfrecord-00000-of-00031 r2d2_faceblur-train.tfrecord-00001-of-00031 r2d2_faceblur-train.tfrecord-00002-of-00031; do curl -sL -o droid_100/1.0.0/$f https://storage.googleapis.com/gresearch/robotics/droid_100/1.0.0/$f; done; echo done droid
mkdir -p mcap-r2b-robotarm && curl -sL -o mcap-r2b-robotarm/metadata.yaml https://api.ngc.nvidia.com/v2/resources/nvidia/isaac/r2bdataset2024/versions/1/files/r2b_robotarm/metadata.yaml && curl -sL -o mcap-r2b-robotarm/r2b_robotarm_0.mcap https://api.ngc.nvidia.com/v2/resources/nvidia/isaac/r2bdataset2024/versions/1/files/r2b_robotarm/r2b_robotarm_0.mcap; echo done mcap
mkdir -p droid_100_full/1.0.0 && curl -s "https://storage.googleapis.com/storage/v1/b/gresearch/o?prefix=robotics/droid_100/1.0.0/&fields=items(name)" | python3 -c "import json,sys;[print(i[\"name\"].split(\"/\")[-1]) for i in json.load(sys.stdin)[\"items\"]]" | while read f; do curl -sL -o "droid_100_full/1.0.0/$f" "https://storage.googleapis.com/gresearch/robotics/droid_100/1.0.0/$f"; done; echo done droid_100_full
