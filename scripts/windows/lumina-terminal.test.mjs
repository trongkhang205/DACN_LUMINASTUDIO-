import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import width from 'string-width';
import {frame, diff, pollFile, clean, fit} from './lumina-terminal.mjs';

test('changing one line does not repaint the whole screen',()=>{
  assert.equal(diff(['a','b'],['a','b']),'');
  assert.equal(diff(['a','b'],['a','c']),'\x1b[2;1Hc\x1b[K');
});
test('keeps a spare column to prevent scroll and wrap',()=>{
  for(const [w,h] of [[120,30],[80,24],[50,12],[130,37]]) {
    const lines=frame(w,h);
    assert.equal(lines.length,h);
    assert.ok(lines.every(line=>width(line)<w));
  }
  assert.equal(width(fit('Chữ 日本語',8)),8);
});
test('strip terminal control and mask token',()=>{
  assert.equal(clean('\x1b[2Jtoken=secret'),'token=[ẩn]');
});
test('reads a split Vietnamese line once and follows file truncation',t=>{
  const file=path.join(os.tmpdir(),'lumina-log-'+crypto.randomUUID());
  fs.writeFileSync(file,'abc\nCh');
  t.after(()=>fs.unlinkSync(file));
  const cursor={};
  assert.deepEqual(pollFile(file,cursor),['abc']);
  const bytes=Buffer.from('ữ\n');
  fs.appendFileSync(file,bytes.subarray(0,1));
  assert.deepEqual(pollFile(file,cursor),[]);
  fs.appendFileSync(file,bytes.subarray(1));
  assert.deepEqual(pollFile(file,cursor),['Chữ']);
  assert.deepEqual(pollFile(file,cursor),[]);
  fs.writeFileSync(file,'a\n');
  assert.deepEqual(pollFile(file,cursor),['a']);
});
