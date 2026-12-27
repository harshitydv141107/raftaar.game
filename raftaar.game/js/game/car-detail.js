"use strict";

(() => {
  const R = window.Raftaar;
  if (!R?.renderer) return;

  R.poseCar = (car, realistic, distance, steer, braking, load) => {
    if (!car.levels) return;
    const model = car.levels[car.level];
    model.rotation.x = realistic ? -load * 0.008 : 0;
    model.rotation.z = realistic ? -steer * 0.012 : 0;
    for (const wheel of car.wheels[car.level]) {
      wheel.rotation.set(
        -distance / wheel.userData.wheelRadius,
        wheel.userData.frontWheel ? -steer * 0.29 : 0,
        0,
        "YXZ",
      );
    }
  };
})();
