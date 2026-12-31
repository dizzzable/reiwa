import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

// Exercise the pinned host bootstrap only, with a fixed local test program.
// The production worker protocol also has browser tests on the isolated stand.
const source = readFileSync(new URL('../../web/public/runtime40.html', import.meta.url), 'utf8');
const bootstrap = source.slice(source.indexOf('function bootstrap()'), source.indexOf('function draw('));

it('dispatches unnamed framework buttons without fabricating a named SDK click or sharing a DOM object', () => {
  const messages: {type:string; a?:string}[] = [];
  const clicks: string[] = [];
  const port = {postMessage: (data:typeof messages[number]) => messages.push(data),
    onmessage: undefined as ((e: {data: {type:string; value:string | number}}) => void) | undefined};
  const context = {
    Event: class { stopImmediatePropagation() {} },
    addEventListener(_type:string, listener:(e:unknown)=>void) { start = listener; },
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval,
    performance:{now:()=>10}, messages, clicks,
  };
  let start!: (event:unknown) => void;
  runInNewContext(bootstrap + `
    bootstrap.call(this);
    registerGame(sdk => {
      sdk.on('click',id => clicks.push('named:' + id));
      const button = sdk.document.createElement('button');
      const span = sdk.document.createElement('span');
      span.textContent = 'Press';
      button.appendChild(span);
      button.onclick = event => clicks.push(event.currentTarget.textContent);
      const named = sdk.document.createElement('button');
      named.id = 'action';
      sdk.document.body.append(sdk.document.createComment('anchor'),button,named);
    });
  `, context, {timeout: 1000});
  start({isTrusted:true, ports:[port], data:{initial:{}, platform:{fullstack:true,ui:'dom'}, nodes:[]}});
  const serialized = messages.find(message => message.type === 'dom')?.a;
  const tree = JSON.parse(serialized!);
  expect(tree[0]).toBe('');
  expect(tree[1]).toMatchObject({tag:'button', id:'', uid:expect.any(Number), children:[{tag:'span',children:['Press']}]});
  expect(tree[2]).not.toHaveProperty('uid');
  port.onmessage!({data:{type:'click',value:tree[1].uid}});
  port.onmessage!({data:{type:'click',value:'action'}});
  expect(clicks).toEqual(['Press','named:action']);
});
