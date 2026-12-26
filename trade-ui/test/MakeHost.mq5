#property strict
int OnInit(){ 
 string s="BRIDGE";
 Print("create ",CustomSymbolCreate(s,"Bridge")," ",GetLastError());
 CustomSymbolSetInteger(s,SYMBOL_DIGITS,2); CustomSymbolSetDouble(s,SYMBOL_POINT,0.01);
 CustomSymbolSetString(s,SYMBOL_DESCRIPTION,"Host chart of the phone bridge");
 MqlRates r[]; ArrayResize(r,300); datetime t=D'2024.01.01';
 for(int i=0;i<300;i++){ r[i].time=t+i*60; r[i].open=r[i].high=r[i].low=r[i].close=1; r[i].tick_volume=1; r[i].spread=0; r[i].real_volume=0;}
 Print("rates ",CustomRatesUpdate(s,r)," ",GetLastError()); SymbolSelect(s,true);
 EventSetTimer(4);
 return 0;}
void OnTimer(){ Print("closing"); TerminalClose(0);}
