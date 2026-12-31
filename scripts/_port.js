'use strict';
// A port for a check's own server: require('./_port')(). checks.py gives each check it runs side by side its own range
// (CHECK_PORTS, "20000-23000"), so no two can land on one port: on 12-31 two did, each read the other's server, and a
// deploy stopped on code that was right. Run by hand, the range is all of 20000 to 32000 (the system hands out its own
// from 32768 up). A check that starts several servers counts up from its port, so each call is 50 clear of the ones before.
const [LO, HI] = (process.env.CHECK_PORTS || '20000-32000').split('-').map(Number);
const given = [];
module.exports = () => {
  let p;
  do p = LO + Math.floor(Math.random() * (HI - LO - 50)); while (given.some(q => Math.abs(p - q) < 50));
  given.push(p);
  return p;
};
