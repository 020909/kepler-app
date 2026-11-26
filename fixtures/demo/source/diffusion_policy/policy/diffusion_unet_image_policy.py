"""The policy the demo config names, in the shape the real module has."""


class DiffusionUnetImagePolicy:
    def __init__(self, shape_meta=None, noise_scheduler=None):
        self.shape_meta = shape_meta
        self.noise_scheduler = noise_scheduler
