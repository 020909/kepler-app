"""The scheduler the demo config names, in the shape the real module has."""


class DDIMScheduler:
    def __init__(self, num_train_timesteps=100, beta_start=0.0001, beta_end=0.02, **kwargs):
        self.num_train_timesteps = num_train_timesteps
        self.beta_start = beta_start
        self.beta_end = beta_end
