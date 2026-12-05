import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWasteCode,wastePointUrl} from '../apps/web/src/waste-qr.ts';

test('waste QR links only identify local points and never navigate to arbitrary URLs',()=>{
  const token='waste-point_123';
  assert.equal(parseWasteCode(wastePointUrl(token)),token);
  assert.equal(parseWasteCode(' W-001 '),'W-001');
  assert.equal(parseWasteCode('http://127.0.0.1:4317/app/?waste=abc','http://127.0.0.1:4317'),'abc');
  for(const value of ['https://evil.test/app/?waste=abc','https://one.ctandart.kz.evil.test/app/?waste=abc','javascript:alert(1)','https://one.ctandart.kz/api/delete?waste=abc','https://one.ctandart.kz/app/?waste=one&waste=two','https://one.ctandart.kz/app/?waste=../','https://x:y@one.ctandart.kz/app/?waste=abc'])assert.equal(parseWasteCode(value),null,value);
  assert.throws(()=>wastePointUrl('../escape'));
});
