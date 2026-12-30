// The item sheet's quantity: reading it back and guessing its unit. Run: `npm run test:js`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { guessUnit, splitQuantity } from './shopping-units.ts';

test('guesses a unit from the name, in several languages, without matching inside other words', () => {
    assert.equal(guessUnit('Milk'), 'bottle');
    assert.equal(guessUnit('Eggs'), 'carton');
    assert.equal(guessUnit('Ouă'), 'carton');
    assert.equal(guessUnit('Pâine'), 'loaf');
    assert.equal(guessUnit('Brød'), 'loaf');
    assert.equal(guessUnit('Eggplant'), null);
    assert.equal(guessUnit('Batteries'), null);
});

test('splits a free-text quantity into a number and the rest', () => {
    assert.deepEqual(splitQuantity('2 bags'), { n: 2, unit: 'bags' });
    assert.deepEqual(splitQuantity('1,5 kg'), { n: 1.5, unit: 'kg' });
    assert.deepEqual(splitQuantity('3'), { n: 3, unit: '' });
    assert.deepEqual(splitQuantity(null), { n: 1, unit: '' });
    assert.deepEqual(splitQuantity('a few'), { n: null, unit: 'a few' });
});
