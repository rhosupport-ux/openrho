// Visible Rho must remain fluid, never freeze mid-float.
// Tray-hidden stops the GPU loop completely; microphone and events remain independent.
export function frameDelay({visible}){return visible?1000/60:null;}
