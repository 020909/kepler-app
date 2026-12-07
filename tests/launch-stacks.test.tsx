import { describe, expect, it } from 'vitest';
import { homeCards, readStacks, saveStacks, stacksFromScan } from '../src/renderer/src/design/stacks';

function memory(): Storage {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as Storage;
}

describe('what a person works with (launch)', () => {
  it('is unanswered until saved, and keeps only known stacks', () => {
    const store = memory();
    expect(readStacks(store)).toBeNull();
    saveStacks(store, ['ros2', 'isaac', 'ros2', 'nonsense' as never]);
    expect(readStacks(store)).toEqual(['ros2', 'isaac']);
  });

  it('shows a ROS 2 and Isaac team its own cards, and no SO-101 demos', () => {
    const { cards, simDemos } = homeCards(['ros2', 'isaac']);
    expect(cards).toEqual(['real-model-test', 'ros2-recording', 'bad-episodes', 'import-results']);
    expect(simDemos).toBe(false);
  });

  it('keeps the SO-101 demos for LeRobot only', () => {
    expect(homeCards(['lerobot']).simDemos).toBe(true);
    expect(homeCards(['robomimic', 'openpi']).simDemos).toBe(false);
  });

  it('always offers four cards with a real result first', () => {
    for (const stacks of [[], ['own'], ['gr00t'], ['ros2', 'isaac', 'lerobot', 'robomimic', 'openpi']] as const) {
      const { cards } = homeCards(stacks);
      expect(cards).toHaveLength(4);
      expect(cards[0]).toBe('real-model-test');
      expect(new Set(cards).size).toBe(4);
    }
  });

  it('ticks what the first-launch scan found', () => {
    expect(stacksFromScan(['datasets'], ['8 ROS 2 bags (MCAP)', '2 HDF5 datasets'])).toEqual(['ros2', 'robomimic']);
    expect(stacksFromScan(['model-cache'], ['3 models in the Hugging Face cache'])).toEqual([]);
  });
});

describe('Home with an answer (launch)', () => {
  it('shows a ROS 2 team its cards and no SO-101 chip or demos', async () => {
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { LoopStation } = await import('../src/renderer/src/stations/loop/LoopStation');
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.setItem('kepler:stacks', JSON.stringify(['ros2', 'isaac']));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<LoopStation />));
    const cards = [...host.querySelectorAll('[data-loop-example]')].map((card) => card.getAttribute('data-loop-example'));
    expect(cards).toEqual(['real-model-test', 'ros2-recording', 'bad-episodes', 'import-results']);
    /**
     * B8 changed this on purpose: a ROS 2 team now gets ROS 2 chips instead of no chips, and the
     * bring-up chip names the SO-101 it brings up. What must stay true is that the LeRobot demo
     * chips are gone and that the one request naming a physical arm carries its stand-in badge.
     */
    const chips = [...host.querySelectorAll('[data-loop-chip]')].map((chip) => chip.getAttribute('data-loop-chip'));
    expect(chips).toEqual(['ros2-bag', 'ros2-topic', 'ros2-bringup']);
    expect(chips).not.toContain('wide');
    expect(chips).not.toContain('place');
    expect(host.querySelector('[data-standin]')).not.toBeNull();
    act(() => root.unmount());
    host.remove();
    localStorage.removeItem('kepler:stacks');
  });

  it('puts a stand-in badge on the Newton and Cosmos requests an Isaac team sees', async () => {
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { LoopStation } = await import('../src/renderer/src/stations/loop/LoopStation');
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.setItem('kepler:stacks', JSON.stringify(['isaac']));
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(<LoopStation />));
    const chips = [...host.querySelectorAll('[data-loop-chip]')];
    expect(chips.map((chip) => chip.getAttribute('data-loop-chip'))).toEqual(['isaac-task', 'isaac-newton', 'isaac-cosmos']);
    for (const id of ['isaac-newton', 'isaac-cosmos']) {
      const chip = host.querySelector(`[data-loop-chip="${id}"]`);
      expect(chip?.querySelector('[data-standin="unverified"]')?.textContent).toBe('Stand-in tested · Unverified on hardware');
    }
    act(() => root.unmount());
    host.remove();
    localStorage.removeItem('kepler:stacks');
  });
});

describe('Train for a team that does not use LeRobot (launch)', () => {
  it('offers no simulated SO-101 Deploy tab once they said so', async () => {
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { TrainStation } = await import('../src/renderer/src/stations/train/TrainStation');
    const { useWorkbench } = await import('../src/renderer/src/state/workbench');
    useWorkbench.setState({ root: '/lab/project' } as never);
    localStorage.setItem('kepler:stacks', JSON.stringify(['ros2']));
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => root.render(<TrainStation />));
    expect(host.querySelector('[data-train-view="deploy"]')).toBeNull();
    act(() => root.unmount());
    localStorage.setItem('kepler:stacks', JSON.stringify(['lerobot']));
    const again = createRoot(host);
    await act(async () => again.render(<TrainStation />));
    expect(host.querySelector('[data-train-view="deploy"]')).not.toBeNull();
    act(() => again.unmount());
    localStorage.removeItem('kepler:stacks');
    useWorkbench.setState({ root: null } as never);
  });
});
