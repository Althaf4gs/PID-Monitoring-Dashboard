import type { PidGains } from '../types/telemetry';

/**
 * Second-order damped control plant driven by a discrete PID controller.
 * Provides authentic step response, overshoot, oscillation, and damping
 * behavior so users can tune and inspect waveforms before pairing hardware.
 */
export class PidPlantSimulator {
  private position = 0;
  private velocity = 0;
  private integral = 0;
  private prevError = 0;
  private filteredDeriv = 0;
  private lastOutput = 0;
  private externalImpulse = 0;

  // Physical plant constants tuned for responsive visual feedback
  private readonly plantGain = 0.42;
  private readonly naturalDamping = 1.65;
  private readonly loadFriction = 0.12;
  private readonly outputLimit = 100;

  public reset(): void {
    this.position = 0;
    this.velocity = 0;
    this.integral = 0;
    this.prevError = 0;
    this.filteredDeriv = 0;
    this.lastOutput = 0;
    this.externalImpulse = 0;
  }

  public applyDisturbance(magnitude = -32): void {
    this.externalImpulse += magnitude;
  }

  public step(
    gains: PidGains,
    enabled: boolean,
    dt: number
  ): { setpoint: number; measured: number; error: number; output: number } {
    const safeDt = Math.min(Math.max(dt, 0.005), 0.1);
    const error = gains.setpoint - this.position;

    let output = 0;
    const speedScale = Math.max(0.05, Math.min(1, gains.setspeed / 255));
    if (enabled) {
      // Anti-windup integral accumulation
      this.integral += error * safeDt;
      const maxIntegral = gains.ki > 0.001 ? this.outputLimit / gains.ki : 150;
      this.integral = Math.max(-maxIntegral, Math.min(maxIntegral, this.integral));

      // Filtered derivative to mirror real ESP32 firmware behavior
      const rawDeriv = (error - this.prevError) / safeDt;
      this.filteredDeriv = this.filteredDeriv * 0.65 + rawDeriv * 0.35;

      const u =
        gains.kp * error +
        gains.ki * this.integral +
        gains.kd * this.filteredDeriv;

      const dynamicLimit = this.outputLimit * speedScale;
      output = Math.max(-dynamicLimit, Math.min(dynamicLimit, u));
    } else {
      // Slowly discharge integral when robot is disabled
      this.integral *= 0.92;
      this.filteredDeriv *= 0.7;
    }

    this.prevError = error;
    this.lastOutput = output;

    // Second-order plant integration with small internal substeps for stability
    const subSteps = 4;
    const subDt = safeDt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      const accel =
        this.plantGain * output -
        this.naturalDamping * this.velocity -
        this.loadFriction * (this.position * 0.08) +
        this.externalImpulse;

      this.velocity += accel * subDt;
      this.position += this.velocity * subDt;
      this.externalImpulse *= 0.65;
    }

    // Gentle sensor noise (realistic encoder/IMU jitter)
    const noise = (Math.random() - 0.5) * (enabled ? 0.35 : 0.12);
    const measured = this.position + noise;

    return {
      setpoint: gains.setpoint,
      measured,
      error: gains.setpoint - measured,
      output: this.lastOutput,
    };
  }
}
