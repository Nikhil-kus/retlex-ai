import { train,classify } from '../src/lib/intelligence/classifier';
import { training,validation,heldOut } from '../src/lib/intelligence/dataset';
import { writeFileSync } from 'node:fs';
const model=train(training);
const evaluate=(rows:typeof validation)=>({correct:rows.filter(s=>classify(model,s.text).intent===s.intent).length,total:rows.length});
const json=JSON.stringify(model);
writeFileSync('src/lib/intelligence/model.json',json);
console.log(JSON.stringify({architecture:'multinomial Naive Bayes, word and character trigrams',train:training.length,validation:evaluate(validation),heldOut:evaluate(heldOut),bytes:Buffer.byteLength(json)},null,2));
