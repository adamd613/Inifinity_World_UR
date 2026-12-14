import assert from 'node:assert'
import {
  createStarterGameState,
  giveGold,
  spendGold,
  getPartyGold,
  syncGoldItem,
  applyEffect,
  enterScene,
} from '../shared/state'
import {
  processGeminiFunctionCalls,
  extractJsonAndSanitizeNarration,
} from '../shared/aiGeminiShared'
import { buildStateContext } from '../shared/aiPrompts'
import { askOfflineDM } from '../server/ai/offline'
import { generateScene, defaultSpec } from '../shared/sceneBuilder'

async function runCurrencyTests() {
  console.log('=== [Infinity World] Currency & Gold Economy System Tests ===\n')

  // -------------------------------------------------------------
  // Test 1: Starter Game State & Level-Scaled Gold
  // -------------------------------------------------------------
  console.log('--- Test 1: Starter Gold Initialization & Level Scaling ---')
  const stateLvl1 = createStarterGameState({
    character: { archetype: 'vanguard', name: 'Sir Valen', level: 1 } as any,
  })
  assert.strictEqual(stateLvl1.gold, 50, 'Level 1 party should start with 50 GP')
  const goldItemLvl1 = stateLvl1.inventory.find((i) => i.name.toLowerCase() === 'gold coins')
  assert(goldItemLvl1, 'Inventory must contain Gold Coins item')
  assert.strictEqual(goldItemLvl1.quantity, 50, 'Inventory Gold Coins quantity must match state.gold (50)')
  console.log(`✓ Level 1 party starts with ${stateLvl1.gold} GP and ${goldItemLvl1.quantity}x ${goldItemLvl1.name}`)

  const stateLvl3 = createStarterGameState({
    startingLevel: 3,
    character: { archetype: 'arcanist', name: 'Morrigan', level: 3 } as any,
  })
  assert.strictEqual(stateLvl3.gold, 200, 'Level 3 party should start with 200 GP (50 + 2 * 75)')
  const goldItemLvl3 = stateLvl3.inventory.find((i) => i.name.toLowerCase() === 'gold coins')
  assert(goldItemLvl3, 'Inventory must contain Gold Coins item for higher level party')
  assert.strictEqual(goldItemLvl3.quantity, 200, 'Inventory Gold Coins must match 200 GP')
  console.log(`✓ Level 3 party starts with scaled gold: ${stateLvl3.gold} GP`)

  // -------------------------------------------------------------
  // Test 2: giveGold & spendGold Core Helpers
  // -------------------------------------------------------------
  console.log('\n--- Test 2: giveGold & spendGold Helper Operations ---')
  const state = createStarterGameState()
  assert.strictEqual(getPartyGold(state), 50)

  const earnRes = giveGold(state, 150, 'Trophy Bounty')
  assert.strictEqual(earnRes.success, true)
  assert.strictEqual(earnRes.amount, 150)
  assert.strictEqual(state.gold, 200)
  assert.strictEqual(getPartyGold(state), 200)
  const invAfterEarn = state.inventory.find((i) => i.name === 'Gold Coins')
  assert.strictEqual(invAfterEarn?.quantity, 200, 'Inventory Gold Coins must sync to 200')
  console.log(`✓ giveGold added 150 GP -> Total: ${state.gold} GP (Inventory synced: ${invAfterEarn?.quantity}x)`)

  const spendRes = spendGold(state, 60, 'Purchased Chain Shirt')
  assert.strictEqual(spendRes.success, true)
  assert.strictEqual(spendRes.amount, 60)
  assert.strictEqual(state.gold, 140)
  const invAfterSpend = state.inventory.find((i) => i.name === 'Gold Coins')
  assert.strictEqual(invAfterSpend?.quantity, 140, 'Inventory Gold Coins must sync to 140')
  console.log(`✓ spendGold deducted 60 GP -> Remaining: ${state.gold} GP (Inventory synced: ${invAfterSpend?.quantity}x)`)

  const overspendRes = spendGold(state, 500, 'Excalibur Greatsword')
  assert.strictEqual(overspendRes.success, false, 'Overspending must fail')
  assert.strictEqual(state.gold, 140, 'State gold must not change on failed spend')
  assert(overspendRes.message.includes('Not enough gold'), 'Overspend should return clear error message')
  console.log(`✓ Overspend correctly rejected: "${overspendRes.message}"`)

  // Emptying treasury
  spendGold(state, 140)
  assert.strictEqual(state.gold, 0)
  const invAfterEmpty = state.inventory.find((i) => i.name === 'Gold Coins')
  assert(!invAfterEmpty, 'Gold Coins item should be cleared from inventory when treasury reaches 0')
  console.log(`✓ Treasury emptied to 0 GP; Gold Coins item cleanly cleared from inventory`)

  // Adding back gold regenerates the inventory item
  giveGold(state, 75)
  assert.strictEqual(state.gold, 75)
  const invRegenerated = state.inventory.find((i) => i.name === 'Gold Coins')
  assert(invRegenerated && invRegenerated.quantity === 75, 'Gold Coins item reinstated in pack')
  console.log(`✓ Gaining gold after 0 correctly regenerates Gold Coins item in pack (${invRegenerated.quantity}x)`)

  // -------------------------------------------------------------
  // Test 3: applyEffect Protocol Integration
  // -------------------------------------------------------------
  console.log('\n--- Test 3: applyEffect Protocol Integration ---')
  const testState = createStarterGameState()
  assert.strictEqual(testState.gold, 50)

  // 3a. Native 'give_gold' effect
  const giveFxLines = applyEffect(testState, {
    type: 'give_gold',
    amount: 80,
    reason: 'Sarcophagus Relics',
  })
  assert.strictEqual(testState.gold, 130)
  assert(giveFxLines.some((l) => l.includes('130 gp')), 'give_gold should return formatted log line')
  console.log(`✓ applyEffect({ type: 'give_gold' }): ${giveFxLines[0]}`)

  // 3b. Native 'spend_gold' effect
  const spendFxLines = applyEffect(testState, {
    type: 'spend_gold',
    amount: 45,
    reason: 'Tavern Feast & Bedroll',
  })
  assert.strictEqual(testState.gold, 85)
  assert(spendFxLines.some((l) => l.includes('85 gp')), 'spend_gold should return formatted log line')
  console.log(`✓ applyEffect({ type: 'spend_gold' }): ${spendFxLines[0]}`)

  // 3c. Backward compatibility: 'give_item' with 'Gold Coins'
  applyEffect(testState, {
    type: 'give_item',
    item: { name: 'Gold Coins', quantity: 25, kind: 'treasure' },
  })
  assert.strictEqual(testState.gold, 110, 'give_item with Gold Coins must route to giveGold')
  console.log(`✓ applyEffect({ type: 'give_item', item: 'Gold Coins' }) seamlessly synchronized state.gold -> ${testState.gold} GP`)

  // 3d. Backward compatibility: 'remove_item' with 'Gold Coins'
  applyEffect(testState, {
    type: 'remove_item',
    itemName: 'Gold Coins',
    quantity: 10,
  })
  assert.strictEqual(testState.gold, 100, 'remove_item with Gold Coins must route to spendGold')
  console.log(`✓ applyEffect({ type: 'remove_item', itemName: 'Gold Coins' }) seamlessly synchronized state.gold -> ${testState.gold} GP`)

  // -------------------------------------------------------------
  // Test 4: AI DM Tool Calls & Text Extraction
  // -------------------------------------------------------------
  console.log('\n--- Test 4: AI DM Tool Calling & Markdown Prose Extraction ---')
  // 4a. Function calling
  const mockCalls = [
    { name: 'give_gold', args: { amount: 65, reason: 'Bandit Ambush Spoils' } },
    { name: 'spend_gold', args: { amount: 15, reason: 'Torch & Oil Supplies' } },
  ]
  const processed = processGeminiFunctionCalls(mockCalls, { actorId: testState.leaderId, state: testState } as any, 'Narration')
  assert.strictEqual(processed.effects.length, 2)
  assert.strictEqual(processed.effects[0].type, 'give_gold')
  assert.strictEqual((processed.effects[0] as any).amount, 65)
  assert.strictEqual(processed.effects[1].type, 'spend_gold')
  assert.strictEqual((processed.effects[1] as any).amount, 15)
  console.log('✓ processGeminiFunctionCalls successfully transformed give_gold & spend_gold calls into effects')

  // 4b. Bracket regex parsing from raw narrative prose
  const rawNarrativeWithBrackets = `The locked cedar chest clicks open. Nestled in satin are shimmering pearls and coins! [Award Gold: 120] In exchange for safe passage through the iron gate, you slip the guard a bribe. [Spend Gold: 30]`
  const sanitized = extractJsonAndSanitizeNarration(rawNarrativeWithBrackets)
  assert.strictEqual(sanitized.extractedCalls.length, 2)
  assert.strictEqual(sanitized.extractedCalls[0].name, 'give_gold')
  assert.strictEqual((sanitized.extractedCalls[0].args as any).amount, 120)
  assert.strictEqual(sanitized.extractedCalls[1].name, 'spend_gold')
  assert.strictEqual((sanitized.extractedCalls[1].args as any).amount, 30)
  assert(!sanitized.cleanText.includes('[Award Gold: 120]'), 'Bracketed pseudo-tool command must be stripped from narrative text')
  assert(!sanitized.cleanText.includes('[Spend Gold: 30]'), 'Bracketed pseudo-tool command must be stripped from narrative text')
  console.log('✓ extractJsonAndSanitizeNarration cleanly parses and strips [Award Gold: 120] and [Spend Gold: 30]')

  // -------------------------------------------------------------
  // Test 5: DM System Prompt Context Injection
  // -------------------------------------------------------------
  console.log('\n--- Test 5: AI DM State Context Prompt ---')
  const promptCtx = buildStateContext(testState, testState.leaderId)
  assert(promptCtx.includes(`Party Treasury:\n${testState.gold} Gold (gp)`), 'Prompt context must clearly output Party Treasury with exact gold count')
  console.log(`✓ AI DM Prompt Context includes live Party Treasury:\n  "Party Treasury:\n  ${testState.gold} Gold (gp)"`)

  // -------------------------------------------------------------
  // Test 6: Offline DM Chest & Merchant Simulation
  // -------------------------------------------------------------
  console.log('\n--- Test 6: Offline DM Chest Looting & Merchant Commerce ---')
  const simState = createStarterGameState()
  const cryptSpec = defaultSpec('crypt', 'Ancient Crypt', 'A dark mossy crypt', 'light', 1)
  const generatedScene = generateScene({
    ...cryptSpec,
    interactables: [
      { type: 'chest', name: 'Crypt Strongbox', description: 'Gilded strongbox', placement: 'corner', state: 'closed' },
    ],
    npcs: [
      { name: 'Doran the Merchant', role: 'merchant', description: 'A traveling peddler', disposition: 'friendly', dialogue: 'Fine wares for sale!' },
    ],
  })
  enterScene(simState, generatedScene)

  // 6a. Looting a chest
  const chest = simState.scene!.interactables.find((i) => i.type === 'chest')!
  const chestReq = {
    kind: 'interact' as const,
    message: chest.id,
    actorId: simState.leaderId,
    state: simState,
  }
  const chestResp = await askOfflineDM(chestReq)
  const chestGoldFx = chestResp.effects.find((e) => e.type === 'give_gold') as any
  assert(chestGoldFx, 'Looting chest in offline DM must generate give_gold effect')
  assert.strictEqual(chestGoldFx.amount, 35)
  applyEffect(simState, chestGoldFx)
  assert.strictEqual(simState.gold, 85, 'Party gold increased from 50 -> 85 after looting chest')
  console.log(`✓ Offline DM: Looting chest awarded ${chestGoldFx.amount} GP (Party now has ${simState.gold} GP)`)

  // 6b. Buying from a merchant
  const buyReq = {
    kind: 'action' as const,
    message: 'I want to buy a potion from the merchant',
    actorId: simState.leaderId,
    state: simState,
  }
  const buyResp = await askOfflineDM(buyReq)
  const spendFx = buyResp.effects.find((e) => e.type === 'spend_gold') as any
  const itemFx = buyResp.effects.find((e) => e.type === 'give_item') as any
  assert(spendFx && spendFx.amount === 25, 'Buying potion must deduct 25 GP')
  assert(itemFx && itemFx.item.name === 'Healing Draught', 'Buying potion must award Healing Draught')
  for (const fx of buyResp.effects) applyEffect(simState, fx)
  assert.strictEqual(simState.gold, 60, 'Party gold decreased by 25 GP to 60 GP')
  console.log(`✓ Offline DM: Buying Healing Draught spent 25 GP and added potion to pack (Remaining: ${simState.gold} GP)`)

  // 6c. Selling to a merchant
  const sellReq = {
    kind: 'action' as const,
    message: 'I want to sell my extra gear to the merchant',
    actorId: simState.leaderId,
    state: simState,
  }
  const sellResp = await askOfflineDM(sellReq)
  const sellGoldFx = sellResp.effects.find((e) => e.type === 'give_gold') as any
  assert(sellGoldFx && sellGoldFx.amount === 20, 'Selling goods must award 20 GP')
  applyEffect(simState, sellGoldFx)
  assert.strictEqual(simState.gold, 80, 'Party gold increased by 20 GP to 80 GP')
  console.log(`✓ Offline DM: Selling salvage awarded 20 GP (Total: ${simState.gold} GP)`)

  // 6d. Cannot afford purchase
  simState.gold = 5
  syncGoldItem(simState)
  const poorBuyReq = {
    kind: 'action' as const,
    message: 'buy healing draught',
    actorId: simState.leaderId,
    state: simState,
  }
  const poorBuyResp = await askOfflineDM(poorBuyReq)
  const poorSpendFx = poorBuyResp.effects.find((e) => e.type === 'spend_gold')
  assert(!poorSpendFx, 'Should not emit spend_gold when party cannot afford item')
  assert(poorBuyResp.narration.includes("don't have enough"), 'Narration must explain insufficient coin')
  console.log(`✓ Offline DM: Insufficient coin correctly rejected in narrative without deducting gold`)

  // -------------------------------------------------------------
  // Test 7: Scene Transitions & Continuity
  // -------------------------------------------------------------
  console.log('\n--- Test 7: Scene Transitions & Currency Preservation ---')
  simState.gold = 175
  syncGoldItem(simState)
  const nextScene = generateScene(defaultSpec('forest', 'Whispering Woods', 'A verdant green canopy', 'none', 1))
  enterScene(simState, nextScene)
  assert.strictEqual(simState.gold, 175, 'Gold must be preserved across scene transitions')
  const goldCoinsInForest = simState.inventory.find((i) => i.name === 'Gold Coins')
  assert.strictEqual(goldCoinsInForest?.quantity, 175, 'Inventory Gold Coins must be synchronized in new scene')
  console.log(`✓ Scene transition cleanly preserved ${simState.gold} GP in treasury and bag pack`)

  console.log('\n🎉 ALL CURRENCY & GOLD ECONOMY SYSTEM TESTS PASSED!')
}

runCurrencyTests().catch((err) => {
  console.error('❌ Currency test failed:', err)
  process.exit(1)
})
