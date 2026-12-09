import test from 'node:test';
import assert from 'node:assert/strict';
import {plan, cost} from '../app/analytics.ts';

const history = ['first','answer','second','answer','latest'].map((content,i)=>({role:i%2?'assistant':'user',content}));
test('reserve output, warn at 80%, remove the oldest complete exchange only',()=>{
  const full = plan('system',history,16,1000);
  const demand = full.input + 16;
  assert.equal(plan('system',history,16,demand).skip,0);
  assert.equal(plan('system',history,16,demand).near,true);
  assert.equal(full.near,false);
  const tight=plan('system',history,16,demand-1);
  assert.equal(tight.skip,2);
  assert.deepEqual(history.slice(tight.skip).map(m=>m.content),['second','answer','latest']);
  assert.equal(tight.input,plan('system',history.slice(2),16,1000).input);
  const impossible=plan('system',history,16,1);
  assert.equal(impossible.skip,4);
  assert.equal(impossible.fits,false);
});
test('cached input is a subset of input, priced once at its discounted rate',()=>{
  const u={model:'gpt-4.1-mini',input:2000,cached:1000,output:100,total:2100,reported:true};
  assert.ok(Math.abs(cost(u)-0.00066)<1e-12);
  assert.ok(Math.abs(cost({...u,model:'gpt-5-mini'})-0.000475)<1e-12);
});
