#property strict
// What HboxProbe (HboxMTF with its objects kept in memory, see hbox.mjs) draws on TESTFX M5, and the bars it read. Start it on the BRIDGE chart.
string N(datetime t){ return IntegerToString((long)t); }
int Open_(string name){ return FileOpen("hbox\\"+name+".csv",FILE_WRITE|FILE_CSV|FILE_ANSI,','); }
#define SERVER (2*3600)
double g=1.10; int seed=7;
double Rnd(){ seed=(int)((long)seed*48271%2147483647); return seed/2147483647.0-0.5; }
// TestFeed's market, without ticks after it: the original's first scan is then what stays.
void Market_(){
 string s="TESTFX"; CustomSymbolCreate(s,"Test"); 
 CustomSymbolSetInteger(s,SYMBOL_DIGITS,5); CustomSymbolSetDouble(s,SYMBOL_POINT,0.00001); CustomSymbolSetDouble(s,SYMBOL_TRADE_TICK_SIZE,0.00001);
 CustomSymbolSetString(s,SYMBOL_DESCRIPTION,"Made-up test market"); CustomSymbolSetDouble(s,SYMBOL_VOLUME_MIN,0.01);CustomSymbolSetDouble(s,SYMBOL_VOLUME_MAX,100);CustomSymbolSetDouble(s,SYMBOL_VOLUME_STEP,0.01);
 CustomSymbolSetDouble(s,SYMBOL_TRADE_CONTRACT_SIZE,100000);
 datetime now=(TimeGMT()+SERVER)/60*60; int n=20000; MqlRates r[]; ArrayResize(r,n); ZeroMemory(r[0]);
 for(int i=0;i<n;i++){ ZeroMemory(r[i]); r[i].time=now-(n-i)*60; double o=g,h=g,l=g; for(int k=0;k<6;k++){ g+=Rnd()*0.0012; h=MathMax(h,g); l=MathMin(l,g);} r[i].open=NormalizeDouble(o,5);r[i].high=NormalizeDouble(h,5);r[i].low=NormalizeDouble(l,5);r[i].close=NormalizeDouble(g,5);r[i].tick_volume=50+i%30; r[i].spread=8;}
 CustomRatesDelete(s,0,D'2100.01.01'); CustomTicksDelete(s,0,(long)D'2100.01.01'*1000);
 Print("rates ",CustomRatesReplace(s,0,D'2100.01.01',r)," ",GetLastError()); SymbolSelect(s,true);
}
void OnStart(){
 Market_();
 string s="TESTFX"; ENUM_TIMEFRAMES at=PERIOD_M5; FolderCreate("hbox");
 long c=0; for(int k=0;k<60&&c<=0;k++){ SymbolSelect(s,true); Sleep(500); c=ChartOpen(s,at); if(c<=0) Print("chart ",GetLastError()); ResetLastError(); }
 ENUM_TIMEFRAMES tfs[4]={PERIOD_M1,PERIOD_M3,PERIOD_M5,PERIOD_M30};
 for(int i=0;i<4;i++){ MqlRates r[]; for(int k=0;k<50&&CopyRates(s,tfs[i],0,30000,r)<10;k++) Sleep(200); }
 int h=iCustom(s,at,"HboxProbe"); Print("chart ",c," handle ",h," add ",ChartIndicatorAdd(c,0,h)); Sleep(12000);
 for(int i=0;i<4;i++){ MqlRates r[]; int n=CopyRates(s,tfs[i],0,30000,r); int f=Open_(EnumToString(tfs[i])); for(int k=0;k<n;k++) FileWrite(f,N(r[k].time),DoubleToString(r[k].open,5),DoubleToString(r[k].high,5),DoubleToString(r[k].low,5),DoubleToString(r[k].close,5)); FileClose(f); }
 int f; // the probe wrote objects.csv
 datetime t[]; int m=CopyTime(s,at,0,3000,t); f=Open_("buffers"); double b[8][3000]; double x[];
 for(int k=0;k<8;k++){ int g=CopyBuffer(h,k,0,m,x); for(int i=0;i<m;i++) b[k][i]=i<g?x[i]:EMPTY_VALUE; }
 for(int i=0;i<m;i++) FileWrite(f,N(t[i]),b[0][i],b[1][i],b[2][i],b[3][i],b[4][i],b[5][i],b[6][i],b[7][i]);
 FileClose(f); Print("dump done ",m); }
