# Real public datasets, measured (5 Dec 2026)

Each folder was opened the way Data opens it (`pnpm beta:measure <folder>`: open and list episodes, rank quality, read the first episode's plot, read one camera frame), one process per folder, on the owner's 2020 Intel MacBook Pro (16 GB). Times are milliseconds; memory is the process's peak resident size. The downloads are public and were deleted after measuring; `scripts/beta-fetch-datasets.sh` fetches them again.

| Dataset (source) | Format | Size | Episodes | Open | Rank | Camera frame | Peak memory |
|---|---|---|---|---|---|---|---|
| `lerobot/pusht` (Hugging Face, main) | LeRobot v3.0 | 7 MB | 206 | 51 | 216 | 17 (its own mp4 span) | 213 MB |
| `lerobot/aloha_sim_transfer_cube_human` @ v2.1 | LeRobot v2.1 | 68 MB | 50 | 160 | 136 | 2 (one mp4 per episode) | 164 MB |
| robomimic `lift/ph/low_dim_v141.hdf5` (Stanford) | HDF5 | 21 MB | 200 | 1,662 | 815 | none in the file | 165 MB |
| `lerobot-raw/aloha_sim_transfer_cube_human_raw`, 3 episodes | HDF5 (ALOHA / ACT) | 1.0 GB | 3 | 194 | 27 | 20 (top camera, PNG) | 133 MB |
| `gresearch/robotics/droid_100` 1.0.0, 3 shards | RLDS | 190 MB | 11 | 629 | 18 | 40 (JPEG as stored) | 252 MB |
| `gresearch/robotics/droid_100` 1.0.0, all 31 shards | RLDS | 2.1 GB | 100 | 6,480 | 100 | 51 | 604 MB |
| Diffusion Policy `pusht_cchi_v7_replay.zarr` (Columbia) | Zarr v2 | 32 MB | 206 | 253 | 209 | 274 (float32 frame to PNG) | 251 MB |
| NVIDIA Isaac ROS `r2b_robotarm` (NGC, CC-BY 4.0) | ROS 2 MCAP | 1.4 GB | 1 | 1,270 | 40 | 160 (raw `sensor_msgs/Image`, 1280×720 to PNG) | 170 MB |

## What broke, and what was fixed

| Found on | Problem | Fix |
|---|---|---|
| Diffusion Policy PushT Zarr | Did not open at all: its arrays use Blosc **bit** shuffle, which the reader refused. Its frames are float32, not uint8, so no camera either. | Bit-unshuffle (fixture from real numcodecs 0.15.2, chunks with and without whole groups of eight, float32/float64/uint8); float32 frames (0–255 or 0–1) to pixels. |
| NVIDIA r2b robot-arm bag | "No camera": Isaac ROS records raw `sensor_msgs/Image`, and only CompressedImage was shown. | rgb8, bgr8, rgba8, bgra8, mono8 and 16-bit depth to PNG, wide frames sampled to 960 px, colour before depth. |
| DROID-100 (RLDS) | Each of open, rank and plot re-read every shard (6.9 s for 190 MB); a frame re-read whole shards; peak 1.3 GB on the full set; the table and the ranking used different time budgets, so they could count different episodes. | One cached read shared by all steps; a frame reads one record by position; records streamed one at a time; one 60 s budget, and unread shards are named. 190 MB: 6.9 s → 0.7 s. Full set: 9.4 s → 6.5 s, 1.3 GB → 0.6 GB. |
| Every non-LeRobot folder | The LeRobot-only frame audit threw in the log for MCAP, HDF5, RLDS and Zarr, and Data printed "Audit: No findings" for a check that never ran. | The audit runs on LeRobot v3 only; other formats show the quality ranking without an Audit heading. |
| DROID-100, robomimic lift | Nearly every episode was flagged "at the limit" (DROID 100/100, robomimic 192/200): DROID's gripper sits at 0 when open, and robomimic's actions are normalised to ±1 and touch it routinely. A flag on every episode ranks nothing. | Clipping is judged against the dataset: a channel with three or fewer values, or one the whole dataset sits at a bound of on 2 % of frames or more, is not checked. DROID 33/100 flagged (idle, short, jerky), robomimic 16/200. |
| NVIDIA r2b robot-arm bag | "461 dropped frames": ordinary jitter on a 476 Hz joint-state stream. | A gap must also outlast 50 ms (one camera frame at 30 fps). The bag now shows no flags. |
| PushT, two formats | (a check, not a bug) LeRobot v3 and Diffusion Policy's Zarr of the same demonstrations both rank 14 of 206 episodes flagged. | — |
| A parent folder (an unzipped archive) | The refusal named only LeRobot's `meta/info.json`. | It names every format, and a dataset one level down if there is one ("pusht.zarr inside it does: open that one"). |

## Still open

- **Full DROID-100 takes 6.5 s to open.** About three quarters is verifying every record's CRC32C in JavaScript (about 300 MB/s on this machine). The check is what lets Kepler read a damaged shard up to its last good record, so it stays; a native checksum would remove most of the wait.
- **robomimic image files** (`image_v141.hdf5`) returned HTTP 503 from Stanford's server during the run, so robomimic cameras are tested on generated files only.
- **Multi-bag folders at GB scale** were not measured: one 1.4 GB bag opened in 1.3 s with 170 MB peak, and the reader holds joint rows only, so a folder should scale with the number of joint messages, not bytes.
- **UMI's own `.zarr.zip`** (several GB) was not downloaded; UMI's layout is covered by a fixture written with real zarr.
