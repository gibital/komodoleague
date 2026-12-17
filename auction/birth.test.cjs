const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shell } = require('../tools/mesh-lab/clearing-world.mjs');
const { fracture } = require('../tools/mesh-lab/first-breath.mjs');
const { recordFor } = require('./public/birth.mjs');

test('the hatch preserves the original shell faces and repeatable fracture pattern', () => {
  const egg = shell({id:0,x:0,y:0,z:0,lean:.1,twist:.2,rx:.06,ry:.08},null,false);
  const parts = fracture(egg.geometry,'Pumice');
  assert.deepEqual(fracture(egg.geometry,'Pumice'), parts);
  assert(parts.every(p=>p.indices.length && p.indices.length%3===0));
  const triangles = indices => {
    const faces = [];
    for(let i=0;i<indices.length;i+=3) faces.push(indices.slice(i,i+3).join('/'));
    return faces.sort();
  };
  assert.deepEqual(triangles(parts.flatMap(p=>p.indices)),triangles(egg.geometry.index.array));
});

test('birth record keeps the seat order and formats the hour-zero balance and date', () => {
  const allocations=[['SOL',2250],['USDC',3750],['SKR',1500],['AAPLx',2500]];
  const seat={id:0,allocations,initial:'43900000000',hatchedAt:Date.UTC(2026,11,17)/1000};
  const data=recordFor({room:'a1b2c3dd',eggs:[{name:'Pumice'}]},seat);
  assert.equal(data.season,'A1B2C3');
  assert.equal(data.date,'2026-12-17');
  assert.equal(data.balance,'43.9 SOL');
  assert.equal(data.lot,'01');
  assert.equal(data.colors.length,3);
  assert.deepEqual(data.allocations.map(([s])=>s),['SOL','USDC','SKR','AAPLx']);
});
