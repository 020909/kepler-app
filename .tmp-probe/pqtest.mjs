import { parquetWriteBuffer } from 'hyparquet-writer';
import { parquetReadObjects } from 'hyparquet';
const buffer = parquetWriteBuffer({
  columnData: [
    { name: 'episode_index', data: [0n, 0n, 0n] },
    { name: 'observation.state', data: [[1,2,3],[4,5,6],[7,8,9]] },
  ],
  schema: [
    { name: 'root', num_children: 2 },
    { name: 'episode_index', type: 'INT64', repetition_type: 'REQUIRED' },
    { name: 'observation.state', repetition_type: 'REQUIRED', num_children: 1, converted_type: 'LIST' },
    { name: 'list', repetition_type: 'REPEATED', num_children: 1 },
    { name: 'element', type: 'DOUBLE', repetition_type: 'REQUIRED' },
  ],
});
const ab = buffer.buffer ? buffer.buffer : buffer;
const rows = await parquetReadObjects({ file: ab });
console.log(rows.length, String(rows[0].episode_index), JSON.stringify(rows[0]['observation.state']));
