import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const routines = fs.readFileSync('src/components/RoutinesModal.tsx', 'utf8');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(types.includes('skills?: string[]'), 'Routine type must include skills array');
assert(
  /autonomous:\s*\{[\s\S]*run:\s*\(opts:\s*\{[\s\S]*skills\?: string\[\]/.test(types),
  'autonomous run type must accept skills',
);
assert(main.includes('function buildSystemPromptWithSkills'), 'main must compose skill bodies into system prompt');
assert(main.includes('readSkillContent(skillName)'), 'main must reuse cached skill content loader');
assert(main.includes("skills?: string[]"), 'ScheduledRoutine/autonomous opts must accept skills');
assert(main.includes('system: buildSystemPromptWithSkills'), 'scheduled/autonomous payloads must use skill-composed system prompt');
assert(main.includes('skills: Array.isArray(input.skills)'), 'schedule_task must persist skill names');

assert(routines.includes('skillOptions'), 'RoutinesModal must load skill options');
assert(routines.includes('window.api.skills.list()'), 'RoutinesModal must read installed skills');
assert(routines.includes('Attached skills'), 'RoutinesModal must render attached skills picker');
assert(routines.includes('skills: r.skills'), 'Run-now must pass routine skills');
assert(routines.includes('setRoutineSkills'), 'RoutinesModal must update multiple selected skills');

assert(!/Skill compose/.test(roadmap), 'skill compose chaining item still in live roadmap');
assert(/routine skill chaining/.test(done), 'done ledger missing routine skill chaining entry');

console.log('routine skill chaining contract checks passed');
