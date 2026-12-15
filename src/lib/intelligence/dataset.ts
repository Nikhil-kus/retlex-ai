import type { Sample } from './classifier';
// Synthetic, independently authored phrase groups; no merchant or customer data.
const group=(intent:Sample['intent'],texts:string[]):Sample[]=>texts.map(text=>({text,intent}));
export const training:Sample[]=[
 ...group('add',['do kilo chawal','ek packet biscuit laga do','please add one soap','teen litre tel dena','दो किलो चावल','एक पैकेट नमक','चार साबुन डाल दो','put two bags of flour','aadha kilo daal','one bottle milk','bhaiya ek chai aur cheeni','add 3 packets of salt','पांच लीटर तेल']),
 ...group('customer',['Rahul ke naam se bill banao','customer ka mobile number','address Indrapuri Bhopal hai','bill for Amit','customer phone number','नाम से बिल बनाओ','मोबाइल नंबर डाल दो','ग्राहक का पता लिखो','save customer address','uska number daalo','customer details enter karo']),
 ...group('remove',['cheeni hata do','remove rice','delete milk from bill','namak mat daalna','चीनी हटा दो','चावल मत डालना','cancel soap item','tel nikal do','no sugar please','do not add flour']),
 ...group('change',['chawal do nahi teen kilo kar do','change quantity to four','make it two packets instead','wahi bada packet laga do','साबुन दो नहीं तीन कर दो','बड़ा पैकेट कर दो','replace small milk with large','quantity badha do','correct rice quantity','make it one litre']),
 ...group('discount',['das rupaye discount kar do','give a discount of 20','दस रुपये छूट दो','reduce bill by five rupees','discount laga do','bill par chhoot do','apply 10 discount','छूट लगा दो','discount five rupees']),
 ...group('payment',['200 rupaye cash diye hain baaki udhaar','pay by UPI','payment cash','बाकी उधार','नकद भुगतान','upi se payment','card payment received','credit par de do','paid in cash','cash received']),
 ...group('other',['aaj mausam accha hai','hello how are you','what time is it','kal dukaan band hai','आज मौसम अच्छा है','नमस्कार कैसे हो','how is your family','good morning','aaj bahut garmi hai']),
];
export const validation:Sample[]=[
 ...group('add',['add four toothpaste','दो लीटर दूध देना','ek kilo aata bhi']),
 ...group('customer',['bill customer ka naam Rohan','ग्राहक का नंबर लिखो','enter phone number']),
 ...group('remove',['remove biscuits please','दूध हटा देना','namak mat lagana']),
 ...group('change',['change sugar to three kilos','दो नहीं चार किलो कर दो','bada pack karna']),
 ...group('discount',['apply rupee discount','बीस रुपये छूट','discount bees rupaye']),
 ...group('payment',['received cash payment','यूपीआई से भुगतान','baaki udhaar likho']),
 ...group('other',['good afternoon','आज दुकान बंद है','kaise ho bhai']),
];
export const heldOut:Sample[]=[
 ...group('add',['please add five oranges','तीन पैकेट बिस्कुट','bhai ek bottle shampoo laga dena']),
 ...group('customer',['Meena ka mobile number likh do','write customer address','ग्राहक का नाम सीमा']),
 ...group('remove',['delete shampoo item','तेल मत डालना','atta hata dena']),
 ...group('change',['make the amount two litres instead','चार नहीं पांच कर दो','wahi chhota packet kar do']),
 ...group('discount',['give twenty rupees discount please','पांच रुपये छूट लगा दो','pachas rupaye discount']),
 ...group('payment',['payment via card','बाकी रकम उधार है','cash diya hai']),
 ...group('other',['the weather is nice today','आज बहुत गर्मी है','hello bhai kaise ho']),
];
