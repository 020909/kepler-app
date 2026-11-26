"""The dataset reader the demo config names."""


class RealPushTImageDataset:
    def __init__(self, shape_meta=None, horizon=None, **kwargs):
        self.shape_meta = shape_meta
        self.horizon = horizon
