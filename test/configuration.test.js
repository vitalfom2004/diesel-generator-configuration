'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html = read('index.html');
const readme = read('README.md');
const scripts = Object.fromEntries([...html.matchAll(/<script id="(\w+)">([\s\S]*?)<\/script>/g)].map(m=>[m[1],m[2]]));
const ctx = vm.createContext({});
vm.runInContext(scripts.logic,ctx);
new vm.Script(scripts.ui);
const {compare,makeText} = ctx;
const options = vm.runInContext('options',ctx);
const active = answers => Array.from(compare(answers).choices.filter(x=>x.active),x=>x.id);

test('unknowns never imply a frame, canopy, container or chassis', () => {
  assert.deepEqual(active({}),[]);
  assert.match(compare().headline,/место/);
  assert.throws(()=>compare({site:'outdoors'}), /Неизвестный ответ/);
  assert.throws(()=>compare({site:'constructor'}), /Неизвестный ответ/);
});
test('indoor and outdoor shortlists differ', () => {
  assert.deepEqual(active({site:'inside'}),['frame']);
  assert.deepEqual(active({site:'outside'}),['canopy','container']);
  assert.deepEqual(active({site:'outside',access:'inside'}),['container']);
});
test('chassis is independent, rare relocation does not mandate it', () => {
  assert.deepEqual(active({mobility:'often'}),['chassis']);
  assert.deepEqual(active({site:'outside',mobility:'often',access:'inside'}),['container','chassis']);
  assert.deepEqual(active({site:'inside',mobility:'rare'}),['frame']);
  assert.match(makeText(compare({mobility:'rare'})),/отдельной перевозки/);
});
test('site constraints generate relevant checks without inventing performance values', () => {
  const report = compare({site:'outside',mobility:'often',climate:'winter',access:'inside',noise:'specified',space:'limited'});
  const text = report.questions.join(' ');
  for (const pattern of [/температур/,/проход/,/шума/,/маршрут/,/шасси/]) assert.match(text,pattern);
  assert.doesNotMatch(text,/\d+ (?:дБ|кВт|кг|°C)/);
  assert.doesNotMatch(compare({noise:'none'}).questions.join(' '),/шума/);
});
test('enumerate all 972 combinations without conflicting outputs', () => {
  let total = 0;
  function walk(i, answers) {
    if (i===options.length) {
      total++;
      const result = compare(answers);
      const ids = result.choices.filter(x=>x.active).map(x=>x.id);
      assert.equal(result.choices.length,4);
      assert.equal(result.conditions.length,6);
      assert.equal(ids.includes('chassis'),answers.mobility==='often');
      assert.equal(ids.includes('frame'),answers.site==='inside');
      assert.equal(ids.includes('canopy'),answers.site==='outside' && answers.access!=='inside');
      assert.equal(ids.includes('container'),answers.site==='outside');
      assert.doesNotMatch(makeText(result),/undefined|null|NaN/);
      return;
    }
    const [key,,values] = options[i];
    for (const value of Object.keys(values)) walk(i+1,{...answers,[key]:value});
  }
  walk(0,{});
  assert.equal(total,972);
});
test('plain text and JSON preserve conditions, trade-offs and follow-up questions', () => {
  const report = compare({note:' Склад, ворота <4 м '});
  const txt = makeText(report);
  const json = JSON.parse(JSON.stringify(report));
  assert.match(txt,/Склад, ворота <4 м/);
  for (const x of json.choices) for (const value of [x.name,x.strength,x.ask,x.cost,x.detail,x.status]) assert.ok(txt.includes(value));
  for (const q of json.questions) assert.ok(txt.includes(q));
});
test('page event handlers update, export the latest choice, and reset', () => {
  const nodes = {};
  const downloads = [];
  function element() {
    return {value:'',options:[],children:[],events:{},setAttribute(){},remove(){},click(){downloads.push(this.download);},
      add(option){if(!this.options.length)this.value=option.value;this.options.push(option);},
      append(...items){this.children.push(...items);for(const item of items)if(item.id)nodes[item.id]=item;},
      replaceChildren(...items){this.children=items;}, addEventListener(event,fn){this.events[event]=fn;}
    };
  }
  for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes[m[1]]=element();
  const sandbox = vm.createContext({
    document:{body:element(),getElementById:id=>nodes[id],createElement:element,createElementNS:element},
    Option:function(name,value){this.value=value;}, Blob,URL:{createObjectURL:()=> 'blob:test'},setTimeout:()=>{}
  });
  vm.runInContext(scripts.logic,sandbox);
  vm.runInContext(scripts.ui,sandbox);
  assert.equal(nodes.matrix.children.length,4);
  nodes.example.events.click();
  assert.match(nodes.headline.textContent,/кожух и контейнер/);
  assert.match(nodes.reason.textContent,/шасси/);
  nodes.access.value='inside';
  nodes.settings.events.input();
  assert.match(nodes.headline.textContent,/контейнер с проходом/);
  nodes.text.events.click();
  nodes.json.events.click();
  assert.deepEqual(downloads,['dgu-configuration.txt','dgu-configuration.json']);
  nodes.reset.events.click();
  assert.equal(nodes.headline.textContent,compare().headline);
});
test('standalone document and unique links to sales sites with correct attribution', () => {
  assert.doesNotMatch(html,/<script[^>]+src=|<iframe|<link|<form|@import|XMLHttpRequest|sendBeacon|localStorage|fetch\(|innerHTML|document\.write/gi);
  assert.match(html,/name="viewport"/);
  const seen = new Set();
  for (const source of [html, readme]) {
    const links = [...source.matchAll(/https:\/\/[^"\s)]+/g)].map(m=>new URL(m[0].replaceAll('&amp;','&')));
    const sites = new Set();
    for (const url of links) {
      if (url.hostname==='github.com') {
        assert.equal(url.pathname, '/vitalfom2004/diesel-generator-configuration/releases/latest/download/index.html');
        continue;
      }
      assert.ok(['tehnozion.com','tz-krd.ru'].includes(url.host));
      sites.add(url.host);
      const params = url.searchParams;
      assert.equal(params.get('utm_source'),'github');
      assert.equal(params.get('utm_medium'),'referral');
      assert.equal(params.get('utm_campaign'),'dgu_config');
      const place = params.get('utm_content');
      assert.ok(place && !seen.has(place));
      seen.add(place);
    }
    assert.equal(sites.size,2);
  }
  for(const name of ['tehnozion.ru','kzgu.ru','kzde.ru','generator-tehnozion.ru','tehnozion-generator.ru']) {
    assert.ok(readme.includes(String.fromCharCode(96)+name+String.fromCharCode(96)));
  }
});
