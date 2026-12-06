const P=require(__dirname+'/../pipeline.js'),G=require(__dirname+'/../generators.js'),R=require(__dirname+'/../refine.js'),C=require(__dirname+'/../data/corpus.js');
const A=P.run(),pulse=G.weeklyPulse(A),fee=G.feeExplainer(A);
let pass=0,fail=0;const ok=(n,c,d)=>{c?pass++:fail++;console.log((c?'  ok   ':'  FAIL ')+n+(d?'  - '+d:''))};
const ctx={reviews:C.REVIEWS};
// baseline all green
let g=R.check('pulse',pulse.markdown,ctx);ok('generated pulse passes all guardrails',g.every(x=>x.ok),g.filter(x=>!x.ok).map(x=>x.label+': '+x.detail).join('; '));
g=R.check('explainer',fee.markdown,ctx);ok('generated explainer passes all guardrails',g.every(x=>x.ok),g.filter(x=>!x.ok).map(x=>x.label+': '+x.detail).join('; '));
// guardrails bite
let bad=pulse.markdown.replace(/> "([^"]{12})/,'> "totally invented text $1');
ok('invented quote is caught',!R.check('pulse',bad,ctx).find(x=>x.id==='verbatim').ok);
ok('word cap is caught',!R.check('pulse',pulse.markdown+' '+'word '.repeat(30),ctx).find(x=>x.id==='words').ok);
let e7=fee.markdown.replace('Sources:','- extra bullet one\n- extra bullet two\n\nSources:');
ok('7th bullet is caught',!R.check('explainer',e7).find(x=>x.id==='bullets').ok);
ok('missing Last checked is caught',!R.check('explainer',fee.markdown.replace(/_?Last checked:[^\n]*/,'')).find(x=>x.id==='checked').ok);
ok('advice wording is caught',!R.check('explainer',fee.markdown.replace('Groww charges','You should buy because Groww charges')).find(x=>x.id==='tone').ok);
ok('3rd source link is caught',!R.check('explainer',fee.markdown.replace('_Last','- [x](https://example.com)\n\n_Last')).find(x=>x.id==='sources').ok);
// rules: pulse
let r=R.applyRules('pulse',pulse.markdown,'make it shorter');ok('shorter changes pulse',r.changed&&R.words(r.text)<R.words(pulse.markdown),R.words(pulse.markdown)+' -> '+R.words(r.text));
ok('shortened quotes stay verbatim',R.check('pulse',r.text,ctx).find(x=>x.id==='verbatim').ok);
r=R.applyRules('pulse',pulse.markdown,'remove quote 2');ok('remove quote 2',r.changed&&R.pulseQuotes(r.text).length===2&&!R.check('pulse',r.text,ctx).find(x=>x.id==='quotecount').ok);
r=R.applyRules('pulse',pulse.markdown,'focus actions on support');ok('focus on support',r.changed&&/first-reply|wait time/i.test(r.text)&&R.check('pulse',r.text,ctx).find(x=>x.id==='actions').ok);
r=R.applyRules('pulse',pulse.markdown,'replace action 2 with Ship a fee calculator in the order flow');ok('replace action 2',r.changed&&/2\. Ship a fee calculator in the order flow/.test(r.text),r.notes.join('|'));
r=R.applyRules('pulse',pulse.markdown,'add note: Support volume doubled after the Nov outage.');ok('add note',r.changed&&/Support volume doubled/.test(r.text),r.notes.join('|'));
r=R.applyRules('pulse',pulse.markdown,'sing me a song');ok('unknown instruction is honest',!r.changed&&/could not map/.test(r.notes.join(' ')),r.notes[0]);
// explainer
r=R.applyRules('explainer',fee.markdown,'simplify');ok('simplify swaps levies bullet',r.changed&&!/0\.00307/.test(r.text)&&R.check('explainer',r.text).every(x=>x.ok),r.notes.join('|'));
r=R.applyRules('explainer',fee.markdown,'remove bullet 6');ok('remove bullet 6',r.changed&&R.parseExplainer(r.text).bullets.length===5);
r=R.applyRules('explainer',fee.markdown,'add bullet Brokerage is also charged on cancelled intraday orders.');ok('cannot exceed 6 bullets',!r.changed&&/limit/.test(r.notes.join(' ')),r.notes[0]);
let f5=R.applyRules('explainer',fee.markdown,'remove bullet 6').text;
r=R.applyRules('explainer',f5,'add bullet A new neutral fact.');ok('can add back to 6',r.changed&&R.parseExplainer(r.text).bullets.length===6);
r=R.applyRules('explainer',fee.markdown,'replace bullet 2 with Each executed order is charged separately.');ok('replace bullet 2',/Each executed order is charged separately\./.test(r.text)&&r.changed);
ok('round-trip keeps sources + date',(()=>{const p=R.parseExplainer(R.buildExplainer(R.parseExplainer(fee.markdown)));return p.sources.length===2&&/Dec 2026/.test(p.lastChecked)})());
// email
const em={to:['a@x.com'],subject:'Weekly Product Pulse + Customer Clarification - 6 Dec 2026',note:''};
r=R.applyRules('email',em,'to b@y.com, c@z.com');ok('set recipients',r.text.to.join()==='b@y.com,c@z.com');
r=R.applyRules('email',em,'cc d@w.com');ok('cc adds',r.text.to.length===2);
r=R.applyRules('email',em,'subject: Hello');ok('bad subject flagged',!R.check('email',r.text).find(x=>x.id==='subject').ok);
r=R.applyRules('email',em,'add intro: Hi team, quick one before standup.');ok('intro note',r.text.note.startsWith('Hi team'));
console.log('\n'+pass+' passed, '+fail+' failed');process.exit(fail?1:0)
