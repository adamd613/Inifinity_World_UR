import { THEME_DEFAULT_NPCS, sanitizeSpec, generateScene, THEMES } from '../shared/sceneBuilder'
import { createNpc, describeEntityShort } from '../shared/rules'
import type { Theme } from '../shared/types'

async function run() {
  console.log('=== [Infinity World] NPC Dialogue, World Role & Lore Verification ===\n')

  const GENERIC_PHRASES = [
    'what are you doing',
    'what brings you through here',
    'what brings you here',
    'hail, adventurer',
  ]

  // 1. Verify default NPCs across all themes
  console.log('--- Step 1: Checking THEME_DEFAULT_NPCS for role, dialogue, and lore ---')
  for (const theme of THEMES) {
    const npcs = THEME_DEFAULT_NPCS[theme]
    if (!npcs || npcs.length === 0) continue

    for (const npc of npcs) {
      if (!npc.role || !npc.role.trim()) {
        throw new Error(`Theme ${theme} NPC "${npc.name}" is missing a world role!`)
      }
      if (!npc.dialogue || !npc.dialogue.trim()) {
        throw new Error(`Theme ${theme} NPC "${npc.name}" is missing initial dialogue!`)
      }
      if (!npc.lore || !npc.lore.trim()) {
        throw new Error(`Theme ${theme} NPC "${npc.name}" is missing lore/rumors!`)
      }

      const lowerDialogue = npc.dialogue.toLowerCase()
      for (const phrase of GENERIC_PHRASES) {
        if (lowerDialogue.includes(phrase)) {
          throw new Error(`NPC "${npc.name}" dialogue contains generic phrase: "${phrase}"`)
        }
      }

      console.log(`✓ [${theme.toUpperCase()}] ${npc.name} (${npc.role}): "${npc.dialogue.slice(0, 70)}..."`)
    }
  }

  // 2. Verify sanitizeSpec and generateScene preserve role, dialogue, and lore
  console.log('\n--- Step 2: Checking Scene Spec Sanitization & Entity Generation ---')
  const spec = sanitizeSpec({
    theme: 'tavern',
    npcs: [
      {
        name: 'Garrick the Barkeep',
        role: 'Tavernkeeper & Frontier Rumor Broker',
        description: 'Robust tavernkeeper with sharp eyes.',
        disposition: 'friendly',
        dialogue: 'Keep your voices down. The garrison has doubled patrols since the seal broke.',
        lore: 'Knows about mysterious ash falling on the high pass.',
      },
    ],
  })

  if (!spec.npcs[0].role || !spec.npcs[0].dialogue || !spec.npcs[0].lore) {
    throw new Error('sanitizeSpec stripped NPC role, dialogue, or lore!')
  }
  console.log('✓ sanitizeSpec successfully preserved role, dialogue, and lore.')

  const blueprint = generateScene(spec, 'test_tavern')
  if (!blueprint.npcs[0].role || !blueprint.npcs[0].dialogue || !blueprint.npcs[0].lore) {
    throw new Error('generateScene failed to include role, dialogue, or lore in blueprint!')
  }
  console.log('✓ generateScene blueprint successfully populated NPC attributes.')

  const entity = createNpc(blueprint.npcs[0])
  if (entity.role !== 'Tavernkeeper & Frontier Rumor Broker') {
    throw new Error(`createNpc did not copy role! Got: ${entity.role}`)
  }
  if (!entity.dialogue || !entity.lore) {
    throw new Error('createNpc did not copy dialogue or lore!')
  }
  console.log('✓ createNpc entity has role, dialogue, and lore.')

  // 3. Verify AI prompt description for DM context
  const shortDesc = describeEntityShort(entity)
  console.log('\n--- Step 3: Verifying AI DM State Context Description ---')
  console.log('Context line:', shortDesc)
  if (!shortDesc.includes('Role:') || !shortDesc.includes('In-Character Voice:') || !shortDesc.includes('Knowledge/Rumor:')) {
    throw new Error('describeEntityShort does not present NPC role, voice, or rumor to the AI DM!')
  }
  console.log('✓ AI DM prompt context accurately surfaces NPC role, voice, and rumor!')

  console.log('\n🎉 ALL NPC DIALOGUE & WORLD ROLE VERIFICATION TESTS PASSED!')
}

run().catch((err) => {
  console.error('Test failed:', err)
  process.exit(1)
})

