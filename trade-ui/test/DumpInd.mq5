#property strict
// Runs the original indicator and writes its lines and every bar it read.
int h[3]; ENUM_TIMEFRAMES tf[3]={PERIOD_M1,PERIOD_M5,PERIOD_M15}; int tries=0;
void Rates(ENUM_TIMEFRAMES p,int n){ MqlRates r[]; int c=CopyRates("TESTFX",p,0,n,r); int f=FileOpen("dump\\"+EnumToString(p)+".csv",FILE_WRITE|FILE_TXT|FILE_ANSI); for(int i=0;i<c;i++) FileWriteString(f,StringFormat("%I64d,%.5f,%.5f,%.5f,%.5f\n",(long)r[i].time,r[i].open,r[i].high,r[i].low,r[i].close)); FileClose(f);}
int OnInit(){ for(int k=0;k<3;k++) h[k]=iCustom("TESTFX",tf[k],"msMTF"); EventSetTimer(3); return 0;}
void OnTimer(){ tries++; if(tries<4) return; 
 for(int k=0;k<3;k++){ int n=MathMin(Bars("TESTFX",tf[k]),4000); double b0[],b1[],b2[],b3[]; datetime t[];
  CopyTime("TESTFX",tf[k],0,n,t); int c=CopyBuffer(h[k],0,0,n,b0); CopyBuffer(h[k],1,0,n,b1); CopyBuffer(h[k],2,0,n,b2); CopyBuffer(h[k],3,0,n,b3); Print(EnumToString(tf[k])," ",n," ",c," calc ",BarsCalculated(h[k]));
  if(c<=0) return;
  int f=FileOpen("dump\\ind_"+EnumToString(tf[k])+".csv",FILE_WRITE|FILE_TXT|FILE_ANSI); for(int i=0;i<c;i++) FileWriteString(f,StringFormat("%I64d,%.8g,%.8g,%.8g,%.8g\n",(long)t[i],b0[i],b1[i],b2[i],b3[i])); FileClose(f);}
 Rates(PERIOD_M1,20000);Rates(PERIOD_M3,20000);Rates(PERIOD_M5,20000);Rates(PERIOD_M15,20000);Rates(PERIOD_M30,20000); Print("done"); TerminalClose(0);}
