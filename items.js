// Everything sold in the shop. To add an item, list it here and draw it in public/avatar.js.
const make = (slot, list) => list.map(([id, name, price]) => [id, { slot, name, price }]);
module.exports = Object.fromEntries([
  ...make('hat', [['cap', 'Cap', 50], ['beanie', 'Beanie', 80], ['headphones', 'Headphones', 120], ['partyhat', 'Party Hat', 150],
    ['antenna', 'Antenna', 200], ['tophat', 'Top Hat', 300], ['horns', 'Horns', 350], ['wizard', 'Wizard Hat', 400], ['crown', 'Crown', 500], ['halo', 'Halo', 800]]),
  ...make('face', [['wink', 'Wink', 75], ['surprised', 'Surprised', 75], ['mustache', 'Mustache', 150], ['cat', 'Cat Face', 200], ['shades', 'Shades', 300]]),
  ...make('shirt', [['stripes', 'Striped Shirt', 100], ['coretee', 'Core Tee', 100], ['hoodie', 'Hoodie', 200], ['suit', 'Suit', 400]]),
  ...make('pants', [['jeans', 'Jeans', 100], ['shorts', 'Shorts', 75], ['camo', 'Camo Pants', 200], ['tuxpants', 'Dress Pants', 250]]),
  ...make('back', [['backpack', 'Backpack', 150], ['cape', 'Cape', 350], ['sword', 'Sword', 450], ['wings', 'Wings', 1000]])
]);
