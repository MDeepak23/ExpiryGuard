# ExpiryGuard 2.3 · Website price comparison

This optional website update runs with the 2.3 API. Android, Render settings and MongoDB can stay as they are.

## Install on top of version 2.3

1. Extract the ZIP. Review any edits you made since installing 2.3.
2. Open the master branch of MDeepak23/ExpiryGuard. At the root beside package.json, use Add file → Upload files. Drag in the extracted folders together. Check that the changed component is web/Pricing.jsx. Commit the update.
3. Check that Vercel builds that commit with the existing public API setting. Open the production website and use Ctrl+F5. Sign in as manager and open Inventory → Review.

## Why all five discounts can show the same sales

The quantity forecast estimates sales at the current price. A separate calculation looks for evidence that a discount increases sales. It needs at least three qualifying days at the original price and three at the same discount for that SKU and list price. It considers the past 90 days. A qualifying day has one active lot, an unchanged price and continuous availability. Days with receipts, write-offs or a change of price are excluded. Imported daily totals lack price details. They can inform the quantity forecast but cannot establish how demand changed after a discount.

When there is too little price history, the automatic comparison assumes no extra sales. With a positive forecast below the available quantity, the website also shows an example in blue if it changes the comparison. The example assumes 10% more demand per five discount points, relative to list price. It uses the existing read-only pricing endpoint. The example is hidden when returned for a different store revision, date or batch.

## Try the example

Choose Try 10% example or enter 10 in Extra demand per 5% off (%). Keep Daily sales blank to use the existing sales forecast. Use automatic estimate clears only this assumption. Reset clears all trial inputs. Exploring an example leaves stock and prices unchanged. Approve price would change the actual selling price.

For the A101 illustration, 73 forecast sales at ₹15 give ₹365 gross profit at ₹10 cost. Assuming 10% extra demand per step, 20% off makes the price ₹12 and gives 102 projected sales. Those sales earn ₹204 gross profit before write-offs. At ₹12 it takes 183 pieces to reach at least ₹365. The stock clearance target of 4,745 pieces a day is a different calculation, based on 18,977 pieces and four selling days. Even this example leaves 18,875 pieces.

The blue figures are a sensitivity test. The store may see more, fewer or unchanged sales. Never add estimated sales to the actual records.

## Local verification

With the regular 2.3 dependencies and Playwright Chromium installed, run npm run build, then node test/price-sensitivity-browser.js and node test/pricing-browser.js. These tests use isolated sample records. The first test checks the screenshot quantities, custom demand, zero sales, stock limits, a narrow browser and unchanged inventory. The second covers price approval, checkout and the results report.
