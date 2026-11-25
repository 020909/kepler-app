# The demo fixture

A real `diffusion_policy` workspace config, its real task config, and a real CUDA
diagnostic, laid out the way a lab leaves them: a Hydra config tree, a log directory
named by date and time, and nothing else.

```
config/train_diffusion_unet_real_image_workspace.yaml   copied verbatim from diffusion_policy
source/train_diffusion_unet_image_workspace.py          the workspace class, so the schema comes from the code
config/real_pusht_image.yaml                            its defaults: task: real_pusht_image
log/2025-11-25/14-02-11_pusht_image.log                 a real device-mismatch traceback
proposals/wrong-key.json                                the canned proposal, wrong on purpose
proposals/retargeted.json                               the same intent, anchored correctly
```

**The first canned proposal is wrong on purpose.** `training.devcie` is the kind of
answer a model gives when it is guessing from a traceback: right intent, invented key.
The demo's whole point is the product refusing it before a card renders and naming the
key the code actually reads — `training.device`, at line 132 of
`train_diffusion_unet_image_workspace.py`. A fixture that staged the correct answer
first would make the refusal beat a lie.

Nothing here is generated at demo time and nothing here needs a network.
