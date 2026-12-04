class LiberoEnv:
    """Starts from stored initial state `episode_index`, as LeRobot 0.7.0's LIBERO env does."""

    def __init__(self, task_suite_name="libero_spatial", episode_index=0, **kwargs):
        self.task_suite_name = task_suite_name
        self.init_state_id = episode_index
