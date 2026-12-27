import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdminApi} from '../core/admin-api.js';
test('unverified fabricated admin object cannot read or change commercial plans',async()=>{
 const store={query:async()=>{throw Error('must not query')}},repo={transaction:async()=>{throw Error('must not mutate')}};
 const api=createAdminApi(store,repo),principal={role:'super_admin',id:'fake'};
 assert.equal((await api({principal,section:'dashboard',method:'GET'})).status,403);
 assert.equal((await api({principal,section:'plans',method:'POST',body:{}})).status,403);
});
