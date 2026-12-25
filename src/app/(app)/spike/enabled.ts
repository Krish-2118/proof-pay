export const spikeEnabled = () => process.env.NODE_ENV !== "production" || process.env.ENABLE_SPIKE === "true";
