#property strict
// A made-up market: 20000 minutes of history, then ticks for ever. Its clock is GMT+2, as a broker's in winter.
#define SERVER (2*3600)
double g=1.10; int seed=7;
double Rnd(){ seed=(int)((long)seed*48271%2147483647); return seed/2147483647.0-0.5; }
void OnStart(){
 string s="TESTFX"; CustomSymbolCreate(s,"Test"); 
 CustomSymbolSetInteger(s,SYMBOL_DIGITS,5); CustomSymbolSetDouble(s,SYMBOL_POINT,0.00001); CustomSymbolSetDouble(s,SYMBOL_TRADE_TICK_SIZE,0.00001);
 CustomSymbolSetString(s,SYMBOL_DESCRIPTION,"Made-up test market"); CustomSymbolSetDouble(s,SYMBOL_VOLUME_MIN,0.01);CustomSymbolSetDouble(s,SYMBOL_VOLUME_MAX,100);CustomSymbolSetDouble(s,SYMBOL_VOLUME_STEP,0.01);
 CustomSymbolSetDouble(s,SYMBOL_TRADE_CONTRACT_SIZE,100000);
 datetime now=(TimeGMT()+SERVER)/60*60; int n=20000; MqlRates r[]; ArrayResize(r,n); ZeroMemory(r[0]);
 for(int i=0;i<n;i++){ ZeroMemory(r[i]); r[i].time=now-(n-i)*60; double o=g,h=g,l=g; for(int k=0;k<6;k++){ g+=Rnd()*0.0003; h=MathMax(h,g); l=MathMin(l,g);} r[i].open=NormalizeDouble(o,5);r[i].high=NormalizeDouble(h,5);r[i].low=NormalizeDouble(l,5);r[i].close=NormalizeDouble(g,5);r[i].tick_volume=50+i%30; r[i].spread=8;}
 CustomRatesDelete(s,0,D'2100.01.01'); CustomTicksDelete(s,0,(long)D'2100.01.01'*1000);
 Print("rates ",CustomRatesReplace(s,0,D'2100.01.01',r)," ",GetLastError()); SymbolSelect(s,true);
 while(!IsStopped()){ g+=Rnd()*0.0003; MqlTick t[1]; ZeroMemory(t[0]); t[0].time_msc=(long)(TimeGMT()+SERVER)*1000+GetTickCount()%1000; t[0].time=(datetime)(t[0].time_msc/1000); t[0].bid=NormalizeDouble(g,5); t[0].ask=NormalizeDouble(g+0.00008,5); t[0].flags=TICK_FLAG_BID|TICK_FLAG_ASK; CustomTicksAdd(s,t); Sleep(250);} }
