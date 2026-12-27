import { describe,expect,it } from 'vitest';
import { historyMotion, uniqueRows, nextHistoryPage } from '../src/lib/history-page';
import { userRealtimeQueryKeysByType as keys } from '../src/lib/user-realtime-query-keys';
describe('payment and notification history',()=>{
  it('keeps the animation bounded, including reduced motion',()=>{
    for(const i of [0,20,99,100,1000]) {
      expect(historyMotion(i,false).transition.delay).toBeLessThan(0.18);
      expect(historyMotion(i,true).initial).toBe(false);
      expect(historyMotion(i,true).transition.delay).toBe(0);
    }
  });
  it('uses the real payment cache prefix',()=>{
    for(const event of ['payment.completed','payment.failed','promocode.activated'])expect(keys[event]).toContainEqual(['transactions']);
  });
  it('uses a cursor or a legacy page and removes overlapping ids',()=>{
    expect(nextHistoryPage(undefined,1,2)).toEqual({page:2});
    expect(nextHistoryPage(null,1,2)).toBeUndefined();
    expect(nextHistoryPage('pointer',200,undefined)).toEqual({page:200,cursor:'pointer'});
    expect(uniqueRows([{id:0},{id:"0"},{id:17},{id:17}])).toHaveLength(2);
    expect(uniqueRows([{id:'1'},{id:'1'},{id:'2'}])).toHaveLength(2);
  });
});
