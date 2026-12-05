import type { JSX } from 'react';
import {
  Badge,
  Button,
  Dialog,
  Dock,
  EmptyState,
  IconButton,
  Menu,
  Panel,
  SelectField,
  SidebarItem,
  Skeleton,
  SplitPane,
  StatusBar,
  Table,
  Tabs,
  TextField,
  Toast,
  Toolbar,
  ToolbarSeparator,
  Tooltip,
  TreeRow,
  type KitName,
} from '../../components/kit';
import { Icon } from '../../components/kit/icons';

/**
 * Every state of every primitive, as the gallery draws it.
 *
 * The keys are the inventory's own names and the state strings are its own state keys, so a state
 * the registry asks for and this file does not draw is a test failure rather than a gap a person
 * discovers by looking. Each specimen is the real component: the states that are pseudo-classes in a
 * window — hover, pressed, focus — are passed as `state` and the stylesheet declares those beside the
 * live selector, so what a frame shows is the declaration a person will see rather than a picture of
 * what it looked like.
 */
export interface Specimen {
  readonly state: string;
  readonly node: JSX.Element;
}

const ONE = <Icon name="folder" />;

const ROWS = [
  ['pusht-0', '1,200', 'pass'],
  ['pusht-1', '900', 'pass'],
  ['aloha-7', '480', 'warn'],
] as const;

const COLUMNS = [
  { title: 'Episode' },
  { title: 'Frames', numeric: true },
  { title: 'Verdict' },
] as const;

export const SPECIMENS: Readonly<Record<KitName, readonly Specimen[]>> = {
  button: [
    { state: 'default', node: <Button>Recompute</Button> },
    { state: 'primary', node: <Button variant="primary">Open a folder</Button> },
    { state: 'primary-hover', node: <Button variant="primary" state="hover">Open a folder</Button> },
    { state: 'primary-pressed', node: <Button variant="primary" state="pressed">Open a folder</Button> },
    { state: 'ghost', node: <Button variant="ghost">Skip for now</Button> },
    { state: 'danger', node: <Button variant="danger">Remove the take</Button> },
    { state: 'danger-hover', node: <Button variant="danger" state="hover">Remove the take</Button> },
    { state: 'danger-pressed', node: <Button variant="danger" state="pressed">Remove the take</Button> },
    { state: 'hover', node: <Button state="hover">Recompute</Button> },
    { state: 'pressed', node: <Button state="pressed">Recompute</Button> },
    { state: 'focus', node: <Button state="focus">Recompute</Button> },
    { state: 'disabled', node: <Button disabled>Recompute</Button> },
    { state: 'busy', node: <Button busy>Fitting</Button> },
    { state: 'small', node: <Button size="sm">Pin</Button> },
    { state: 'large', node: <Button size="lg" variant="primary">Start the run</Button> },
  ],
  'icon-button': [
    { state: 'default', node: <IconButton label="Refresh" icon="refresh" /> },
    { state: 'hover', node: <IconButton label="Refresh" icon="refresh" state="hover" /> },
    { state: 'focus', node: <IconButton label="Refresh" icon="refresh" state="focus" /> },
    { state: 'pressed', node: <IconButton label="Refresh" icon="refresh" state="pressed" /> },
    { state: 'disabled', node: <IconButton label="Refresh" icon="refresh" disabled /> },
    { state: 'small', node: <IconButton label="Close" icon="close" size="sm" /> },
    { state: 'large', node: <IconButton label="Settings" icon="settings" size="lg" /> },
  ],
  input: [
    { state: 'default', node: <TextField label="Episode range" /> },
    { state: 'filled', node: <TextField label="Episode range" value="0–120" mono="number" /> },
    { state: 'path', node: <TextField label="Root" value="/lab/lerobot/pusht" mono="path" /> },
    { state: 'search', node: <TextField label="Datasets" type="search" icon="search" placeholder="Search datasets" hint="By id or by the thing it is about" /> },
    { state: 'placeholder', node: <TextField label="Root" placeholder="/lab/lerobot/pusht" /> },
    { state: 'hover', node: <TextField label="Episode range" value="0–120" state="hover" /> },
    { state: 'pressed', node: <TextField label="Episode range" value="0–120" state="pressed" /> },
    { state: 'focus', node: <TextField label="Episode range" value="0–120" state="focus" /> },
    { state: 'invalid', node: <TextField label="Learning rate" value="nought" error="A rate is a number, for example 1e-4." /> },
    { state: 'disabled', node: <TextField label="Seed" value="42" disabled /> },
    { state: 'with-hint', node: <TextField label="Batch size" value="64" hint="Read from the policy, not the config." /> },
  ],
  select: [
    { state: 'default', node: <SelectField label="Density" options={['Compact', 'Regular']} /> },
    { state: 'hover', node: <SelectField label="Density" options={['Compact', 'Regular']} state="hover" /> },
    { state: 'pressed', node: <SelectField label="Density" options={['Compact', 'Regular']} state="pressed" /> },
    { state: 'focus', node: <SelectField label="Density" options={['Compact', 'Regular']} state="focus" /> },
    { state: 'invalid', node: <SelectField label="Density" options={['Choose one']} state="invalid" /> },
    { state: 'disabled', node: <SelectField label="Density" options={['Compact']} disabled /> },
  ],
  tabs: [
    {
      state: 'segmented',
      node: <Tabs label="Project views" variant="segmented" items={[{ label: 'Report' }, { label: 'Scene' }]} selectedIndex={0} />,
    },
    {
      state: 'strip',
      node: <Tabs label="Project views" variant="strip" items={[{ label: 'Report' }, { label: 'Scene' }]} selectedIndex={1} />,
    },
    {
      state: 'hover',
      node: <Tabs label="Project views" items={[{ label: 'Report' }, { label: 'Scene', state: 'hover' }]} selectedIndex={0} />,
    },
    {
      state: 'pressed',
      node: <Tabs label="Project views" items={[{ label: 'Report' }, { label: 'Scene', state: 'pressed' }]} selectedIndex={0} />,
    },
    {
      state: 'focus',
      node: <Tabs label="Project views" items={[{ label: 'Report' }, { label: 'Scene', state: 'focus' }]} selectedIndex={0} />,
    },
    { state: 'disabled', node: <Tabs label="Project views" items={[{ label: 'Report' }, { label: 'Scene' }]} disabled /> },
  ],
  'sidebar-item': [
    { state: 'default', node: <SidebarItem label="Sessions" glyph={ONE} /> },
    { state: 'hover', node: <SidebarItem label="Sessions" glyph={ONE} state="hover" /> },
    { state: 'pressed', node: <SidebarItem label="Sessions" glyph={ONE} state="pressed" /> },
    { state: 'current', node: <SidebarItem label="Datasets" glyph={ONE} count="12" current /> },
    { state: 'focus', node: <SidebarItem label="Datasets" glyph={ONE} state="focus" /> },
    { state: 'disabled', node: <SidebarItem label="Rigs" glyph={ONE} disabled /> },
  ],
  'tree-row': [
    { state: 'default', node: <TreeRow label="pusht" hasChildren expanded /> },
    { state: 'level-2', node: <TreeRow label="chunk-000" level={2} hasChildren /> },
    { state: 'expanded', node: <TreeRow label="episode_000000.parquet" level={3} meta="4.1 MB" mono="path" /> },
    { state: 'selected', node: <TreeRow label="episode_000001.parquet" level={3} selected meta="3.8 MB" /> },
    { state: 'hover', node: <TreeRow label="episode_000002.parquet" level={3} state="hover" meta="3.9 MB" /> },
    { state: 'pressed', node: <TreeRow label="episode_000002.parquet" level={3} state="pressed" meta="3.9 MB" /> },
    { state: 'focus', node: <TreeRow label="meta" level={2} state="focus" /> },
  ],
  table: [
    { state: 'default', node: <Table caption="Episodes" columns={COLUMNS} rows={ROWS.map((row) => [...row])} /> },
    {
      state: 'sorted',
      node: (
        <Table
          caption="Episodes, by frames"
          columns={[{ title: 'Episode' }, { title: 'Frames', numeric: true, sort: 'descending' }, { title: 'Verdict' }]}
          rows={[...ROWS].reverse().map((row) => [...row])}
        />
      ),
    },
    { state: 'selected', node: <Table caption="Episodes" columns={COLUMNS} rows={ROWS.map((row) => [...row])} selectedRow={1} /> },
    { state: 'hover', node: <Table caption="Episodes" columns={COLUMNS} rows={ROWS.map((row) => [...row])} state="hover" /> },
    { state: 'pressed', node: <Table caption="Episodes" columns={COLUMNS} rows={ROWS.map((row) => [...row])} state="pressed" /> },
    { state: 'empty', node: <Table caption="Episodes" columns={COLUMNS} rows={[]} emptyLabel="No episode in this folder has been read yet." /> },
    { state: 'compact', node: <Table caption="Episodes" columns={COLUMNS} rows={ROWS.map((row) => [...row])} compact /> },
    {
      state: 'row-actions',
      node: (
        <Table
          caption="Episodes, each with its own menu"
          columns={COLUMNS}
          rows={ROWS.map((row) => [...row])}
          rowAction={() => <IconButton label="Actions for this episode" icon="caret-down" size="sm" />}
        />
      ),
    },
  ],
  panel: [
    { state: 'default', node: <Panel title="Run">The checks read the folder and found three episodes.</Panel> },
    {
      state: 'with-actions',
      node: (
        <Panel title="Run" actions={<Button size="sm">Recompute</Button>}>
          The checks read the folder and found three episodes.
        </Panel>
      ),
    },
    {
      state: 'with-foot',
      node: (
        <Panel title="Run" footer={<span>Read in 412 ms</span>}>
          The checks read the folder and found three episodes.
        </Panel>
      ),
    },
    { state: 'collapsed', node: <Panel title="Run" collapsed>Hidden while collapsed.</Panel> },
    { state: 'busy', node: <Panel title="Run" busy>Reading the folder…</Panel> },
  ],
  dock: [
    {
      state: 'right',
      node: (
        <Dock title="Inspector" edge="right">
          <p style={{ margin: 0 }}>Episode 1: 900 frames, 30 fps, one task.</p>
        </Dock>
      ),
    },
    {
      state: 'bottom',
      node: (
        <Dock title="Terminal" edge="bottom">
          <p style={{ margin: 0 }} data-mono="code">
            $ kepler verify --root ./pusht
          </p>
        </Dock>
      ),
    },
  ],
  toolbar: [
    {
      state: 'default',
      node: (
        <Toolbar label="Table">
          <Button size="sm" variant="ghost">Sort</Button>
          <Button size="sm" variant="ghost">Filter</Button>
        </Toolbar>
      ),
    },
    {
      state: 'with-separator',
      node: (
        <Toolbar label="Table">
          <Button size="sm" variant="ghost">Sort</Button>
          <ToolbarSeparator />
          <Button size="sm" variant="ghost">Pin</Button>
        </Toolbar>
      ),
    },
    {
      state: 'disabled',
      node: (
        <Toolbar label="Table" disabled>
          <Button size="sm" variant="ghost" disabled>Sort</Button>
          <Button size="sm" variant="ghost" disabled>Filter</Button>
        </Toolbar>
      ),
    },
  ],
  menu: [
    { state: 'default', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Duplicate' }]} /> },
    { state: 'hover', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Duplicate', state: 'hover' }]} /> },
    { state: 'pressed', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Duplicate', state: 'pressed' }]} /> },
    {
      state: 'checked',
      node: <Menu label="Row actions" items={[{ label: 'Show verdicts', checked: true }, { label: 'Show paths', checked: false }]} />,
    },
    { state: 'disabled', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Export', disabled: true }]} /> },
    { state: 'separator', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Pin', separatorBefore: true }]} /> },
    { state: 'danger', node: <Menu label="Row actions" items={[{ label: 'Open' }, { label: 'Delete the episode', tone: 'danger' }]} /> },
    { state: 'closed', node: <Menu label="Row actions" state="closed" items={[{ label: 'Open' }, { label: 'Duplicate' }]} /> },
    {
      state: 'header',
      node: (
        <Menu
          label="Status filter"
          header="Status"
          headerMeta="4/5"
          items={[{ label: 'Ready', checked: true }, { label: 'Fitting', checked: true }, { label: 'Failed' }]}
        />
      ),
    },
  ],
  tooltip: [
    {
      state: 'above',
      node: (
        <Tooltip text="The fit is running on this machine" placement="above">
          <Button size="sm">Fit</Button>
        </Tooltip>
      ),
    },
    {
      state: 'below',
      node: (
        <Tooltip text="Read from the cache" placement="below">
          <Button size="sm">Cache</Button>
        </Tooltip>
      ),
    },
    {
      state: 'wide',
      node: (
        <Tooltip text="This dataset names one robot type and one task, so a fit on it is a fit on that rig." placement="below" state="wide">
          <Button size="sm">Task</Button>
        </Tooltip>
      ),
    },
  ],
  dialog: [
    {
      state: 'default',
      node: (
        <Dialog title="Recompute the checks" actions={<><Button>Cancel</Button><Button variant="primary">Recompute</Button></>}>
          The folder is read again and every number on this screen is replaced.
        </Dialog>
      ),
    },
    {
      state: 'confirm',
      node: (
        <Dialog title="Pin these episodes" actions={<><Button>Cancel</Button><Button variant="primary">Pin 12</Button></>}>
          The pinned set is what the next data diff compares against.
        </Dialog>
      ),
    },
    {
      state: 'danger',
      node: (
        <Dialog
          title="Remove the take"
          tone="danger"
          actions={<><Button>Keep it</Button><Button variant="danger">Remove</Button></>}
        >
          The recording is deleted from this profile. The episodes it produced are not.
        </Dialog>
      ),
    },
    {
      state: 'busy',
      node: (
        <Dialog title="Writing the claim" busy actions={<Button disabled>Write</Button>}>
          The claim is being written and signed.
        </Dialog>
      ),
    },
  ],
  toast: [
    { state: 'info', node: <Toast title="Reading the folder" tone="info">Three episodes so far.</Toast> },
    { state: 'pass', node: <Toast title="The checks passed" tone="pass">Every episode has a length and a task.</Toast> },
    { state: 'warn', node: <Toast title="Two episodes are short" tone="warn">Under 30 frames, which a fit will skip.</Toast> },
    { state: 'fail', node: <Toast title="The run stopped" tone="fail">The physics backend did not answer.</Toast> },
    {
      state: 'with-action',
      node: (
        <Toast title="A newer build is available" tone="info" action={<Button size="sm">Open</Button>}>
          0.9.0 to 0.9.1.
        </Toast>
      ),
    },
    { state: 'dismissed', node: <Toast title="Copied the path" tone="pass" dismissed>On its way out.</Toast> },
  ],
  badge: [
    { state: 'neutral', node: <Badge>read-only</Badge> },
    { state: 'info', node: <Badge tone="info">running</Badge> },
    { state: 'pass', node: <Badge tone="pass">pass</Badge> },
    { state: 'warn', node: <Badge tone="warn">near limit</Badge> },
    { state: 'fail', node: <Badge tone="fail">fail</Badge> },
    { state: 'soft', node: <Badge tone="neutral" variant="soft">fixture</Badge> },
    { state: 'dot', node: <Badge tone="info" variant="dot">live</Badge> },
    { state: 'count', node: <Badge variant="count">12</Badge> },
  ],
  'empty-state': [
    {
      state: 'default',
      node: <EmptyState title="Nothing is open" line="Kepler reads LeRobot, ROS 2 bags, HDF5, RLDS and Zarr. Open one and the episodes arrive here." />,
    },
    {
      state: 'with-action',
      node: (
        <EmptyState
          title="No policy repository"
          line="A check needs the code that produced the numbers."
          action={<Button variant="primary">Open a folder</Button>}
        />
      ),
    },
    { state: 'compact', node: <EmptyState compact title="No matches" line="Nothing in this folder is called that." /> },
  ],
  skeleton: [
    { state: 'text', node: <Skeleton shape="text" /> },
    { state: 'block', node: <Skeleton shape="block" /> },
    { state: 'circle', node: <Skeleton shape="circle" /> },
    { state: 'paragraph', node: <Skeleton shape="text" lines={4} /> },
  ],
  'status-bar': [
    {
      state: 'default',
      node: <StatusBar segments={[{ label: 'pusht' }, { label: '30 fps' }, { label: 'load 0.4', mono: 'number' }]} />,
    },
    {
      state: 'with-verdict',
      node: (
        <StatusBar
          segments={[
            { label: 'pusht' },
            { label: 'checks passed', tone: 'pass' },
            { label: '1 near limit', tone: 'warn' },
          ]}
        />
      ),
    },
    { state: 'busy', node: <StatusBar busy segments={[{ label: 'pusht' }, { label: 'reading the folder' }]} /> },
  ],
  'split-pane': [
    {
      state: 'horizontal',
      node: (
        <SplitPane
          orientation="horizontal"
          start={<span>The episodes</span>}
          end={<span>The inspector</span>}
        />
      ),
    },
    {
      state: 'vertical',
      node: <SplitPane orientation="vertical" start={<span>The canvas</span>} end={<span>The terminal</span>} />,
    },
    {
      state: 'focus',
      node: <SplitPane state="focus" start={<span>The episodes</span>} end={<span>The inspector</span>} />,
    },
  ],
};
