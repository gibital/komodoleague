// Leave the camera fixed through opening size. Ease into the pullback so
// crossing the framing limit does not abruptly stop apparent body growth.
export function framedPortfolioScale(worldScale:number):number{
 if(worldScale<=1)return worldScale;
 if(worldScale>=1.16)return 1.08;
 const crossing=(worldScale-1)/.16;
 return 1+.16*crossing*(1-crossing/2);
}

// Optional comparison camera: the same world scale uses the same drawn size
// across observations. Values above 7.5 may extend beyond the image frame.
export function portfolioDisplayScale(worldScale:number|undefined,framedScale:number|undefined,fixed:boolean):number{
 if(fixed&&worldScale!==undefined&&Number.isFinite(worldScale)&&worldScale>0)return worldScale/7.5;
 return framedScale??1;
}
