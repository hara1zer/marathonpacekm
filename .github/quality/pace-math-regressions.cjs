/* Independent arithmetic expectations and boundaries, with no DOM dependency. */
'use strict';
const assert=require('node:assert/strict');
const math=require('../../assets/pace-math.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
assert.equal(math.parseFinish('2:00:00'),7200);
assert.equal(math.parseFinish('23:59:59'),86399);
for(const s of ['', '2:00', '2:60:00', '24:00:00', '-1:00:00', '0:00:00', 'Infinity']) assert.equal(math.parseFinish(s),null,s);
assert.equal(math.parsePace('5:30.5'),330.5);
for(const s of ['', '0:00','5:60','5.5','-5:00','5:30.55','Infinity']) assert.equal(math.parsePace(s),null,s);
assert.equal(math.pace(359.96,1),'6:00.0');
assert.equal(math.clock(7199.6),'2:00:00');
const half=math.halfSplits(7200);
assert.deepEqual(half.map(x=>math.clock(x.seconds)),['0:28:26','0:56:53','1:25:19','1:53:45','2:00:00']);
assert.equal(math.pace(7200/math.HALF,1),'5:41.3');
assert.equal(math.pace(7200/math.HALF*math.MILE,1),'9:09.2');
assert.deepEqual(math.trackTimes(300).map(x=>x.seconds),[60,120,240,300,480]);
near(110/.4,275);assert.equal(math.pace(275),'4:35');assert.equal(math.pace(275*math.MILE,1),'7:22.6');
assert.notEqual(math.trackTimes(300).at(-1).seconds,300*math.MILE);
const set=math.trackSession(300,400,6,60);
assert.deepEqual(set,{laps:1,lapSeconds:120,remainder:0,partialSeconds:0,repSeconds:120,
  fastMetres:2400,fastSeconds:720,breaks:5,recoverySeconds:300,totalSeconds:1020});
const partial=math.trackSession(275,1000,3,45);
assert.deepEqual([partial.laps,partial.lapSeconds,partial.remainder,partial.partialSeconds,partial.totalSeconds],[2,110,200,55,915]);
assert.equal(math.trackSession(300,200,1,90).totalSeconds,60);
assert.equal(math.trackSession(300,800,2,0).totalSeconds,480);
near(math.trackSession(480/1.609344,400,6,60).totalSeconds,1015.8196134574086);
for (const args of [[0,400,6,60],[300,0,6,60],[300,200.1,6,60],[300,400,0,60],[300,400,2.5,60],
                    [300,400,6,-1],[300,400,6,NaN],[300,10001,6,0],[300,400,1000,0],[300,400,6,3601]]) {
  assert.throws(()=>math.trackSession(...args),RangeError);
}
assert.deepEqual(math.timedSession(300,3,5,60),{fastSeconds:900,breaks:2,recoverySeconds:120,totalSeconds:1020,
  metres:1000,laps:2,remainder:200,lapSeconds:120});
const seven=math.timedSession(300,3,7,60);
assert.deepEqual([seven.fastSeconds,seven.totalSeconds,seven.metres,seven.laps,seven.remainder],[1260,1380,1400,3,200]);
assert.equal(math.timedSession(300,1,0.5,90).totalSeconds,30);
assert.equal(math.timedSession(300,4,2.5,0).totalSeconds,600);
const estimated=math.timedSession(286,3,5,60);
assert.equal(estimated.metres,1049);
near(estimated.lapSeconds,114.4);
for(const args of [[0,3,5,60],[300,0,5,60],[300,1.5,5,60],[300,100,5,60],[300,3,0,60],
  [300,3,5.2,60],[300,3,61,60],[300,3,5,-1],[300,3,5,0.5],[300,3,5,3601]]){
  assert.throws(()=>math.timedSession(...args),RangeError);
}
const plan=math.taperSchedule(40,50,[0,3,0,2,0,1]);
assert.deepEqual(plan,{total:20,days:[0,10,0,6.7,0,3.3]});
for(const weights of [[1,1,1,1,1,1],[0,0,0,0,0,1],[1,2,3,4,5,6]]){
 const p=math.taperSchedule(37.7,47,weights);
 near(p.days.reduce((a,b)=>a+b,0),p.total);
}
assert.throws(()=>math.taperSchedule(40,50,[0,0,0,0,0,0]),RangeError);
assert.throws(()=>math.taperSchedule(40,50,[1,1,-1,1,1,1]),RangeError);
assert.throws(()=>math.halfSplits(Infinity),RangeError);
assert.throws(()=>math.trackTimes(0),RangeError);
assert.throws(()=>math.pace(NaN),RangeError);
console.log('Pace references: half checkpoints, both units, track arithmetic, rounding, day allocations and invalid boundaries passed.');

const {schedule} = require('../../assets/run-walk.js');
const base = {target: 14400, run: 540, walk: 60, walkingPace: 600};
const four = schedule({...base, stops: [{km: 20, seconds: 300}]});
// 23 walks of 100 m, 23 full runs and another five minutes of running.
near(four.runningPace, 12720 / 39.895);
assert.equal(math.pace(four.runningPace, 1), '5:18.8');
assert.equal(four.rows.length, 44);
assert.deepEqual(four.rows.at(-1), {km: 42.195, arrival: 14400, departure: 14400});
near(four.rows[0].arrival, four.runningPace);
near(four.rows[19].departure - four.rows[19].arrival, 300);
const nonstop = schedule(base);
near(nonstop.runningPace, 12960 / 39.795);
assert.ok(nonstop.rows.every(row => row.arrival === row.departure));
assert.equal(nonstop.rows.at(-1).arrival, base.target);
assert.equal(schedule({...base, target: 14370}).walkingTime, 23 * 60 + 30);

// At 5:00/km each cycle covers 1.8 km running and 0.1 km walking.
// Pause midway through both phases, including two stops at one checkpoint.
const stops = Object.freeze([{km: 1.85, seconds: 90}, {km: 1, seconds: 30}, {km: 1, seconds: 10}]);
const checkpoints = Object.freeze([42.195, 2, 1.9, 1.8, 1, 1, 0]);
const example = { ...base, target: 22 * 600 + 0.395 * 300 + 130, stops, checkpoints };
const split = schedule(example);
near(split.runningPace, 300);
assert.deepEqual(split.rows.map(row => row.km), [0, 1, 1.8, 1.85, 1.9, 2, 42.195]);
split.rows.forEach(({arrival, departure}, i) => {
  near(arrival, [0, 300, 580, 610, 730, 760, example.target][i]);
  near(departure, [0, 340, 580, 700, 730, 760, example.target][i]);
});
assert.deepEqual(schedule(example), split);
for (const bad of [{target: 0}, {walkingPace: 1}, {walk: -1}, {run: 0}, {target: Infinity},
  {checkpoints: [43]}, {stops: [{km: 1, seconds: 14400}]}, {stops: [{km: 42.195, seconds: 1}]},
  {stops: [{km: 0, seconds: 1}]}, {stops: [{km: 5, seconds: -1}]}, {stops: [null]}]) {
  assert.equal(schedule({...base, ...bad}), null);
}
console.log('Run/walk: stops, partial cycles, arrival, departure, rounding and exact finish passed.');
