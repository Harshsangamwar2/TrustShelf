// Regenerates src/data/samples.js and public/samples/*.svg (run: node scripts/gen-samples.mjs).
import fs from 'node:fs';
import { art } from '../src/data/art.js';
// name, brand, category, price (INR), days to expiry, qty, low-stock level, unit, shape, hue, extra
const R = [
['Amul Butter 500g','Amul','Dairy',285,-2,12,10,'packs','box',48],['Amul Taaza Milk 1L','Amul','Dairy',68,1,40,20,'packs','pouch',210],
['Mother Dairy Dahi 400g','Mother Dairy','Dairy',45,-1,20,8,'cups','cup',200],['Mother Dairy Lassi 200ml','Mother Dairy','Dairy',25,2,34,15,'cups','cup',330],
['Amul Paneer 200g','Amul','Dairy',95,6,14,8,'packs','box',150],['Amul Cheese Slices 200g','Amul','Dairy',150,70,22,10,'packs','box',52],
['Patanjali Cow Ghee 500ml','Patanjali','Dairy',340,90,31,8,'jars','jar',40,{ recall: 'Batch under quality check. Stop selling and keep aside.' }],['Farm Eggs Tray 30','Local farm','Dairy',210,8,12,5,'trays','tray',30],
['Britannia Brown Bread 400g','Britannia','Bakery',55,-1,10,8,'loaves','bread',24],
['Coca-Cola 750ml','Coca-Cola','Beverages',40,110,44,18,'bottles','bottle',358],['Sprite 750ml','Coca-Cola','Beverages',40,120,28,12,'bottles','bottle',140],
['Thums Up Can 300ml','Coca-Cola','Beverages',40,150,46,18,'cans','can',215],['Frooti Mango 600ml','Parle Agro','Beverages',40,100,30,12,'bottles','bottle',36],
['Real Mixed Fruit Juice 1L','Dabur','Beverages',110,45,16,6,'packs','carton',24],['Tata Tea Gold 500g','Tata','Beverages',270,210,18,8,'packs','box',350],
['Bru Instant Coffee 100g','Nestle','Beverages',290,330,14,8,'jars','jar',20],
['Tata Salt 1kg','Tata','Staples',28,200,80,30,'packs','pouch',220],['Aashirvaad Atta 5kg','ITC','Staples',265,120,4,10,'bags','sack',38],
['Fortune Sunflower Oil 1L','Fortune','Staples',155,150,26,10,'bottles','bottle',45],['Patanjali Mustard Oil 1L','Patanjali','Staples',175,200,3,8,'bottles','bottle',62],
['Tata Sampann Toor Dal 1kg','Tata','Staples',175,240,42,12,'packs','pouch',46],['India Gate Basmati Rice 5kg','India Gate','Staples',599,300,11,8,'bags','sack',90],
['Madhur Sugar 1kg','Madhur','Staples',50,360,75,25,'packs','pouch',200],
['Maggi Masala Noodles 70g','Nestle','Snacks',14,45,55,30,'packs','pouch',8],['Parle-G Biscuits 200g','Parle','Snacks',20,60,48,25,'packs','box',18],
["Lay's Classic Salted 52g","Lay's",'Snacks',20,40,60,25,'packs','pouch',55],['Kurkure Masala Munch 90g','Kurkure','Snacks',20,38,52,25,'packs','pouch',25],
["Haldiram's Aloo Bhujia 200g","Haldiram's",'Snacks',55,80,33,12,'packs','pouch',20],['Britannia Good Day Cashew 100g','Britannia','Snacks',30,55,48,20,'packs','box',28],
['Everest Turmeric Powder 200g','Everest','Spices',60,270,40,12,'boxes','box',40],['MDH Garam Masala 100g','MDH','Spices',85,260,25,10,'boxes','box',14],
['Surf Excel Easy Wash 1kg','Surf Excel','Household',130,600,19,10,'packs','pouch',215],['Vim Dishwash Gel 500ml','Vim','Household',99,500,23,8,'bottles','bottle',120],
['Harpic Toilet Cleaner 500ml','Harpic','Household',99,600,18,8,'bottles','bottle',195],
['Dettol Original Soap 125g','Dettol','Personal care',55,700,66,20,'bars','box',130],['Colgate Strong Teeth 150g','Colgate','Personal care',98,500,2,10,'tubes','tube',0],
['Lifebuoy Soap 125g','Lifebuoy','Personal care',40,650,58,20,'bars','box',358],
["Kellogg's Corn Flakes 475g","Kellogg's",'Breakfast',205,130,17,8,'boxes','box',8],['Tata Sampann Poha 500g','Tata','Breakfast',55,140,21,8,'packs','pouch',48],
['Dabur Honey 250g','Dabur','Breakfast',160,400,15,6,'jars','jar',34],
];
if (R.length !== 40) throw new Error('need exactly 40, got ' + R.length);
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
fs.mkdirSync('public/samples', { recursive: true });
const out = R.map(([name, brand, category, price, expIn, quantity, low, unit, shape, hue, ex = {}]) => {
  const s = slug(name);
  fs.writeFileSync(`public/samples/${s}.svg`, decodeURIComponent(art(shape, hue, name, unit).replace('data:image/svg+xml;utf8,', '')));
  return { name, brand, category, price, expIn, quantity, low, unit, shape, hue, image: `samples/${s}.svg`, ...(ex.recall ? { recall: ex.recall } : {}) };
});
fs.writeFileSync('src/data/samples.js', '// The 40 starter products added to a new shop. Pictures are bundled in /public/samples. Edit or delete any of them in the app.\nexport const SAMPLES = ' + JSON.stringify(out).replace(/\},\{/g, '},\n{') + ';\n');
console.log(out.length, 'products');
