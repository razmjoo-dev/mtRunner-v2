//+------------------------------------------------------------------+
//| PhoneBridge.mq5                                                  |
//| Connects a hidden MetaTrader 5 terminal to the app's own trading |
//| screen: price history, live bars and quotes, the account, orders |
//| and positions.                                                   |
//|                                                                  |
//| It talks through files in MQL5\Files\bridge, so the terminal     |
//| needs no allowed web address and no DLL:                         |
//|   in\<n>.req    one request, "key=value" lines                   |
//|   out\<n>.res   its answer, JSON                                 |
//|   out\live.json what is true now, JSON, written when it changes  |
//| Every file is written under another name and renamed when it is  |
//| whole, so a reader never sees half of one.                       |
//+------------------------------------------------------------------+
#property copyright "MT5 Runner"
#property version   "1.00"
#property strict

#define BRIDGE_VERSION   1
#define IN_DIR           "bridge\\in\\"
#define OUT_DIR          "bridge\\out\\"
#define TIMER_MS         40
#define LIVE_MS          120      // the shortest time between two live.json
#define HEARTBEAT_MS     2000     // live.json is written at least this often
#define HISTORY_WAIT_MS  15000    // how long a history request waits for the server
#define MAX_BARS         50000
#define TRADE_MAX_AGE    10       // seconds: an older trade request is refused, never executed late

input long InpMagic     = 20261223;   // Magic number of the orders sent from the phone
input int  InpDeviation = 20;         // Largest slippage in points, when the request names none

//--- one request
struct Request
  {
   string            id;
   string            keys[];
   string            values[];
   ulong             deadline;
  };

//--- a series the chart shows or an indicator reads
struct Series
  {
   string            symbol;
   ENUM_TIMEFRAMES   tf;
   string            tfName;
  };

Request  g_waiting[];              // history requests whose bars are still on their way
Series   g_series[];
string   g_symbols[];
string   g_last = "";
ulong    g_lastWrite = 0, g_lastLook = 0;
long     g_count = 0;
string   g_doneIds[], g_doneResults[];   // trade requests done already, by the app's own id

//+------------------------------------------------------------------+
int OnInit()
  {
   FolderCreate("bridge");
   FolderCreate("bridge\\in");
   FolderCreate("bridge\\out");
   if(!EventSetMillisecondTimer(TIMER_MS))
      return INIT_FAILED;
   WriteLive(true);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
  }

void OnTick() { WriteLive(false); }
void OnTrade() { WriteLive(true); }

void OnTimer()
  {
   ReadRequests();
   RetryWaiting();
   WriteLive(false);
  }

//+------------------------------------------------------------------+
//| JSON and text                                                    |
//+------------------------------------------------------------------+
string Q(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   for(int i = StringLen(s) - 1; i >= 0; i--)
      if(StringGetCharacter(s, i) < 32)
         StringSetCharacter(s, i, ' ');
   return "\"" + s + "\"";
  }

string B(const bool v) { return v ? "true" : "false"; }

//--- a number JSON takes: no "inf" or "nan", no trailing zeros
string N(const double v, const int digits)
  {
   if(!MathIsValidNumber(v) || v == EMPTY_VALUE)
      return "0";
   return DoubleToString(v, digits);
  }

string Get(const Request &r, const string key, const string fallback = "")
  {
   for(int i = ArraySize(r.keys) - 1; i >= 0; i--)
      if(r.keys[i] == key)
         return r.values[i];
   return fallback;
  }

double GetNumber(const Request &r, const string key) { return StringToDouble(Get(r, key, "0")); }

string TimeframeName(const ENUM_TIMEFRAMES tf)
  {
   string name = EnumToString(tf);
   StringReplace(name, "PERIOD_", "");
   return name;
  }

bool ParseTimeframe(const string name, ENUM_TIMEFRAMES &tf)
  {
   static const ENUM_TIMEFRAMES all[] =
     {
      PERIOD_M1, PERIOD_M2, PERIOD_M3, PERIOD_M4, PERIOD_M5, PERIOD_M6, PERIOD_M10, PERIOD_M12, PERIOD_M15, PERIOD_M20,
      PERIOD_M30, PERIOD_H1, PERIOD_H2, PERIOD_H3, PERIOD_H4, PERIOD_H6, PERIOD_H8, PERIOD_H12, PERIOD_D1, PERIOD_W1, PERIOD_MN1
     };
   for(int i = 0; i < ArraySize(all); i++)
      if(TimeframeName(all[i]) == name)
        {
         tf = all[i];
         return true;
        }
   return false;
  }

//+------------------------------------------------------------------+
//| Files                                                            |
//+------------------------------------------------------------------+
int OpenPart(const string name)
  {
   return FileOpen(OUT_DIR + name + ".part", FILE_WRITE | FILE_TXT | FILE_ANSI, 0, CP_UTF8);
  }

bool Publish(const int handle, const string name)
  {
   FileClose(handle);
   return FileMove(OUT_DIR + name + ".part", 0, OUT_DIR + name, FILE_REWRITE);
  }

void WriteOut(const string name, const string text)
  {
   int handle = OpenPart(name);
   if(handle == INVALID_HANDLE)
      return;
   FileWriteString(handle, text);
   Publish(handle, name);
  }

void Answer(const Request &r, const string body) { WriteOut(r.id + ".res", "{\"ok\":true," + body + "}"); }

void Refuse(const Request &r, const string code, const string message)
  {
   WriteOut(r.id + ".res", "{\"ok\":false,\"code\":" + Q(code) + ",\"error\":" + Q(message) + "}");
  }

void ReadRequests()
  {
   string found;
   long search = FileFindFirst(IN_DIR + "*.req", found);
   if(search == INVALID_HANDLE)
      return;
   string names[];
   do
     {
      int n = ArraySize(names);
      ArrayResize(names, n + 1, 32);
      names[n] = found;
     }
   while(FileFindNext(search, found));
   FileFindClose(search);
   // The names are numbers padded to one length: in this order they were sent.
   for(int i = 1; i < ArraySize(names); i++)
      for(int j = i; j > 0 && names[j] < names[j - 1]; j--)
        {
         string swap = names[j];
         names[j] = names[j - 1];
         names[j - 1] = swap;
        }
   for(int i = 0; i < ArraySize(names); i++)
     {
      Request r;
      if(Load(names[i], r))
         Handle(r);
     }
  }

//--- Reads a request and removes it before anything is done with it: one that cannot be removed is not run, so none runs twice.
bool Load(const string name, Request &r)
  {
   int handle = FileOpen(IN_DIR + name, FILE_READ | FILE_TXT | FILE_ANSI | FILE_SHARE_READ, 0, CP_UTF8);
   if(handle == INVALID_HANDLE)
      return false;
   r.id = StringSubstr(name, 0, StringLen(name) - 4);
   r.deadline = GetTickCount64() + HISTORY_WAIT_MS;
   while(!FileIsEnding(handle))
     {
      string line = FileReadString(handle);
      int cut = StringFind(line, "=");
      if(cut <= 0)
         continue;
      int n = ArraySize(r.keys);
      ArrayResize(r.keys, n + 1, 16);
      ArrayResize(r.values, n + 1, 16);
      r.keys[n] = StringSubstr(line, 0, cut);
      r.values[n] = StringSubstr(line, cut + 1);
     }
   FileClose(handle);
   return FileDelete(IN_DIR + name);
  }

//+------------------------------------------------------------------+
//| Requests                                                         |
//+------------------------------------------------------------------+
void Handle(const Request &r)
  {
   string op = Get(r, "op");
   if(op == "hello")
      Hello(r);
   else if(op == "symbols")
      Symbols(r);
   else if(op == "quit")
     {
      // Closing on its own lets MetaTrader save its settings and the account.
      WriteOut(r.id + ".res", "{\"ok\":true}");
      TerminalClose(0);
     }
   else if(op == "symbol")
      SymbolSpec(r);
   else if(op == "watch")
      Watch(r);
   else if(op == "bars")
     {
      if(!Bars_(r))
         Wait(r);
     }
   else if(op == "deals")
      Deals(r);
   else if(op == "order" || op == "modify" || op == "cancel" || op == "protect" || op == "close" || op == "reverse")
      Trade(r, op);
   else
      Refuse(r, "unknown", "Unknown request: " + op);
  }

void Hello(const Request &r)
  {
   Answer(r, StringFormat("\"bridge\":%d,\"build\":%d,\"terminal\":%s,\"maxBars\":%d",
                          BRIDGE_VERSION, (int)TerminalInfoInteger(TERMINAL_BUILD), Q(TerminalInfoString(TERMINAL_NAME)), (int)TerminalInfoInteger(TERMINAL_MAXBARS)));
  }

//--- every symbol of the broker; written row by row, a broker can have ten thousand
void Symbols(const Request &r)
  {
   int handle = OpenPart(r.id + ".res");
   if(handle == INVALID_HANDLE)
      return;
   int total = SymbolsTotal(false);
   FileWriteString(handle, "{\"ok\":true,\"symbols\":[");
   for(int i = 0; i < total; i++)
     {
      string name = SymbolName(i, false);
      FileWriteString(handle, (i > 0 ? "," : "") + "[" + Q(name) + "," + Q(SymbolInfoString(name, SYMBOL_DESCRIPTION)) + "," + Q(SymbolInfoString(name, SYMBOL_PATH)) + "," + (SymbolInfoInteger(name, SYMBOL_SELECT) != 0 ? "1" : "0") + "]");
     }
   FileWriteString(handle, "]}");
   Publish(handle, r.id + ".res");
  }

void SymbolSpec(const Request &r)
  {
   string s = Get(r, "symbol");
   bool custom = false;
   if(!SymbolExist(s, custom) || !SymbolSelect(s, true))
     {
      Refuse(r, "symbol", "No such symbol: " + s);
      return;
     }
   int digits = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
   string t = "\"symbol\":" + Q(s) + ",\"description\":" + Q(SymbolInfoString(s, SYMBOL_DESCRIPTION)) + ",\"path\":" + Q(SymbolInfoString(s, SYMBOL_PATH));
   t += StringFormat(",\"digits\":%d,\"point\":%s,\"tickSize\":%s,\"tickValue\":%s,\"contract\":%s", digits, N(SymbolInfoDouble(s, SYMBOL_POINT), 10), N(SymbolInfoDouble(s, SYMBOL_TRADE_TICK_SIZE), 10), N(SymbolInfoDouble(s, SYMBOL_TRADE_TICK_VALUE), 8), N(SymbolInfoDouble(s, SYMBOL_TRADE_CONTRACT_SIZE), 4));
   t += StringFormat(",\"volumeMin\":%s,\"volumeMax\":%s,\"volumeStep\":%s", N(SymbolInfoDouble(s, SYMBOL_VOLUME_MIN), 8), N(SymbolInfoDouble(s, SYMBOL_VOLUME_MAX), 8), N(SymbolInfoDouble(s, SYMBOL_VOLUME_STEP), 8));
   t += StringFormat(",\"stopsLevel\":%d,\"tradeMode\":%d,\"orderMode\":%d", (int)SymbolInfoInteger(s, SYMBOL_TRADE_STOPS_LEVEL), (int)SymbolInfoInteger(s, SYMBOL_TRADE_MODE), (int)SymbolInfoInteger(s, SYMBOL_ORDER_MODE));
   t += ",\"profitCurrency\":" + Q(SymbolInfoString(s, SYMBOL_CURRENCY_PROFIT));
   Answer(r, t);
  }

//--- what live.json carries besides the account: "symbols=A;B" and "series=A:M1;A:M5"
void Watch(const Request &r)
  {
   string parts[];
   ArrayResize(g_symbols, 0);
   ArrayResize(g_series, 0);
   int n = StringSplit(Get(r, "symbols"), ';', parts);
   for(int i = 0; i < n; i++)
      if(parts[i] != "" && SymbolSelect(parts[i], true))
         AddSymbol(parts[i]);
   n = StringSplit(Get(r, "series"), ';', parts);
   for(int i = 0; i < n; i++)
     {
      int cut = -1;                                // the last ":", a symbol's name may hold one
      for(int at = StringFind(parts[i], ":"); at >= 0; at = StringFind(parts[i], ":", at + 1))
         cut = at;
      Series series;
      if(cut <= 0 || !ParseTimeframe(StringSubstr(parts[i], cut + 1), series.tf))
         continue;
      series.symbol = StringSubstr(parts[i], 0, cut);
      series.tfName = StringSubstr(parts[i], cut + 1);
      if(!SymbolSelect(series.symbol, true))
         continue;
      int at = ArraySize(g_series);
      ArrayResize(g_series, at + 1);
      g_series[at] = series;
     }
   Answer(r, StringFormat("\"symbols\":%d,\"series\":%d", ArraySize(g_symbols), ArraySize(g_series)));
   WriteLive(true);
  }

void AddSymbol(const string symbol)
  {
   for(int i = 0; i < ArraySize(g_symbols); i++)
      if(g_symbols[i] == symbol)
         return;
   int n = ArraySize(g_symbols);
   ArrayResize(g_symbols, n + 1);
   g_symbols[n] = symbol;
  }

//--- the newest "count" bars, or those before "before" (seconds); false while the terminal has not loaded them yet
bool Bars_(const Request &r)
  {
   string s = Get(r, "symbol");
   ENUM_TIMEFRAMES tf;
   if(!ParseTimeframe(Get(r, "tf"), tf))
     {
      Refuse(r, "timeframe", "MetaTrader has no such timeframe: " + Get(r, "tf"));
      return true;
     }
   bool custom = false;
   if(!SymbolExist(s, custom) || !SymbolSelect(s, true))
     {
      Refuse(r, "symbol", "No such symbol: " + s);
      return true;
     }
   int count = (int)MathMax(1, MathMin(MAX_BARS, StringToInteger(Get(r, "count", "500"))));
   long before = StringToInteger(Get(r, "before", "0"));
   bool late = GetTickCount64() >= r.deadline;
   MqlRates rates[];
   ArraySetAsSeries(rates, false);
   ResetLastError();
   // "before" pages backwards: start at the newest bar strictly before that time and go back "count" bars.
   // CopyRates with a start TIME copies forward in time, so that call returned the wrong bars for every page after the first.
   int copied = 0;
   if(before > 0)
     {
      int shift = iBarShift(s, tf, (datetime)(before - 1), false);
      copied = shift < 0 ? 0 : CopyRates(s, tf, shift, count, rates);
     }
   else
      copied = CopyRates(s, tf, 0, count, rates);
   if(copied < count && !late)
     {
      // Fewer than asked for: either the terminal is still fetching, or the history starts here.
      bool synchronized = SeriesInfoInteger(s, tf, SERIES_SYNCHRONIZED) != 0;
      datetime first = (datetime)SeriesInfoInteger(s, tf, SERIES_FIRSTDATE);
      datetime server = (datetime)SeriesInfoInteger(s, tf, SERIES_SERVER_FIRSTDATE);
      bool whole = synchronized && first > 0 && (server == 0 || first <= server + PeriodSeconds(tf));
      bool full = Bars(s, tf) >= TerminalInfoInteger(TERMINAL_MAXBARS) - 1;
      if(!whole && !full && !custom)
         return false;
      if(copied <= 0 && before == 0 && !custom)
         return false;
     }
   int handle = OpenPart(r.id + ".res");
   if(handle == INVALID_HANDLE)
      return true;
   int digits = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
   FileWriteString(handle, "{\"ok\":true,\"symbol\":" + Q(s) + ",\"tf\":" + Q(Get(r, "tf")) + ",\"bars\":[");
   for(int i = 0; i < copied; i++)
      FileWriteString(handle, (i > 0 ? "," : "") + Bar(rates[i], digits));
   FileWriteString(handle, "]}");
   Publish(handle, r.id + ".res");
   return true;
  }

string Bar(const MqlRates &b, const int digits)
  {
   return StringFormat("[%I64d,%s,%s,%s,%s,%I64d]", (long)b.time, N(b.open, digits), N(b.high, digits), N(b.low, digits), N(b.close, digits), b.tick_volume);
  }

void Wait(const Request &r)
  {
   int n = ArraySize(g_waiting);
   ArrayResize(g_waiting, n + 1, 8);
   g_waiting[n] = r;
  }

void RetryWaiting()
  {
   static ulong last = 0;
   if(ArraySize(g_waiting) == 0 || GetTickCount64() - last < 150)
      return;
   last = GetTickCount64();
   int kept = 0;
   for(int i = 0; i < ArraySize(g_waiting); i++)
      if(!Bars_(g_waiting[i]))
        {
         if(kept != i)
            g_waiting[kept] = g_waiting[i];
         kept++;
        }
   ArrayResize(g_waiting, kept, 8);
  }

//+------------------------------------------------------------------+
//| Closed deals                                                     |
//+------------------------------------------------------------------+
void Deals(const Request &r)
  {
   datetime from = (datetime)StringToInteger(Get(r, "from", "0"));
   int limit = (int)MathMax(1, MathMin(1000, StringToInteger(Get(r, "limit", "200"))));
   if(!HistorySelect(from, D'2100.01.01'))
     {
      Refuse(r, "history", ErrorText(GetLastError()));
      return;
     }
   string text = "";
   int found = 0;
   for(int i = HistoryDealsTotal() - 1; i >= 0 && found < limit; i--)
     {
      ulong deal = HistoryDealGetTicket(i);
      long type = HistoryDealGetInteger(deal, DEAL_TYPE);
      if(deal == 0 || (type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL))
         continue;
      string s = HistoryDealGetString(deal, DEAL_SYMBOL);
      // The stop and the target are the deal's order's: a deal's own does not carry them.
      double stop = 0, target = 0;
      if(HistoryOrderSelect((ulong)HistoryDealGetInteger(deal, DEAL_ORDER)))
        {
         stop = HistoryOrderGetDouble((ulong)HistoryDealGetInteger(deal, DEAL_ORDER), ORDER_SL);
         target = HistoryOrderGetDouble((ulong)HistoryDealGetInteger(deal, DEAL_ORDER), ORDER_TP);
        }
      text += StringFormat("%s{\"deal\":\"%I64u\",\"order\":\"%I64d\",\"position\":\"%I64d\",\"symbol\":%s,\"side\":\"%s\",\"entry\":%d,\"reason\":%d,\"volume\":%s,\"price\":%s,\"time\":%I64d,\"profit\":%s,\"swap\":%s,\"commission\":%s,\"sl\":%s,\"tp\":%s}",
                           found > 0 ? "," : "", deal, HistoryDealGetInteger(deal, DEAL_ORDER), HistoryDealGetInteger(deal, DEAL_POSITION_ID), Q(s), type == DEAL_TYPE_BUY ? "buy" : "sell",
                           (int)HistoryDealGetInteger(deal, DEAL_ENTRY), (int)HistoryDealGetInteger(deal, DEAL_REASON),
                           N(HistoryDealGetDouble(deal, DEAL_VOLUME), 8), N(HistoryDealGetDouble(deal, DEAL_PRICE), 8), HistoryDealGetInteger(deal, DEAL_TIME_MSC),
                           N(HistoryDealGetDouble(deal, DEAL_PROFIT), 2), N(HistoryDealGetDouble(deal, DEAL_SWAP), 2), N(HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE), 2), N(stop, 8), N(target, 8));
      found++;
     }
   Answer(r, "\"deals\":[" + text + "]");
  }

//+------------------------------------------------------------------+
//| Trading                                                          |
//+------------------------------------------------------------------+
void Trade(const Request &r, const string op)
  {
   string cid = Get(r, "cid");
   for(int i = ArraySize(g_doneIds) - 1; i >= 0 && cid != ""; i--)
      if(g_doneIds[i] == cid)
        {
         WriteOut(r.id + ".res", g_doneResults[i]);
         return;
        }
   long sent = StringToInteger(Get(r, "time", "0"));
   if(MathAbs((long)TimeGMT() - sent) > TRADE_MAX_AGE)
     {
      Refuse(r, "late", "The request reached MetaTrader too late and was not executed.");
      return;
     }
   string why = WhyNoTrading();
   if(why != "")
     {
      Refuse(r, "disabled", why);
      return;
     }
   string result = "";
   if(op == "order")
      result = PlaceOrder(r);
   else if(op == "modify")
      result = ModifyOrder(r);
   else if(op == "cancel")
      result = CancelOrder(r);
   else if(op == "protect")
      result = ProtectPosition(r);
   else if(op == "close")
      result = ClosePosition(r, false);
   else
      result = ClosePosition(r, true);
   if(cid != "")
     {
      if(ArraySize(g_doneIds) >= 200)
        {
         ArrayRemove(g_doneIds, 0, 100);
         ArrayRemove(g_doneResults, 0, 100);
        }
      int n = ArraySize(g_doneIds);
      ArrayResize(g_doneIds, n + 1);
      ArrayResize(g_doneResults, n + 1);
      g_doneIds[n] = cid;
      g_doneResults[n] = result;
     }
   WriteOut(r.id + ".res", result);
   WriteLive(true);
  }

string WhyNoTrading()
  {
   if(!TerminalInfoInteger(TERMINAL_CONNECTED))
      return "MetaTrader is not connected to the trade server.";
   if(!AccountInfoInteger(ACCOUNT_TRADE_ALLOWED))
      return "Trading is not allowed on this account (an investor password, or the account is disabled).";
   if(!AccountInfoInteger(ACCOUNT_TRADE_EXPERT))
      return "The broker does not allow automated trading on this account.";
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
      return "Algo trading is switched off in MetaTrader.";
   return "";
  }

double Price(const string s, const double price)
  {
   if(price <= 0)
      return 0;
   double tick = SymbolInfoDouble(s, SYMBOL_TRADE_TICK_SIZE);
   int digits = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
   return NormalizeDouble(tick > 0 ? MathRound(price / tick) * tick : price, digits);
  }

string BadVolume(const string s, const double volume)
  {
   double least = SymbolInfoDouble(s, SYMBOL_VOLUME_MIN), most = SymbolInfoDouble(s, SYMBOL_VOLUME_MAX), step = SymbolInfoDouble(s, SYMBOL_VOLUME_STEP);
   if(volume < least - 1e-9 || volume > most + 1e-9)
      return StringFormat("The volume must be between %s and %s lots.", DoubleToString(least, 2), DoubleToString(most, 2));
   if(step > 0 && MathAbs(volume / step - MathRound(volume / step)) > 1e-6)
      return StringFormat("The volume must be a multiple of %s lots.", DoubleToString(step, 2));
   return "";
  }

ENUM_ORDER_TYPE_FILLING Filling(const string s)
  {
   long modes = SymbolInfoInteger(s, SYMBOL_FILLING_MODE);
   if((modes & SYMBOL_FILLING_FOK) != 0)
      return ORDER_FILLING_FOK;
   if((modes & SYMBOL_FILLING_IOC) != 0)
      return ORDER_FILLING_IOC;
   return ORDER_FILLING_RETURN;
  }

string Failure(const string code, const string message) { return "{\"ok\":false,\"code\":" + Q(code) + ",\"error\":" + Q(message) + "}"; }

string Send(MqlTradeRequest &t)
  {
   MqlTradeResult result;
   ZeroMemory(result);
   ResetLastError();
   bool sent = OrderSend(t, result);
   // DONE, PLACED and DONE_PARTIAL; NO_CHANGES asks for what is already so.
   bool ok = sent && (result.retcode == TRADE_RETCODE_DONE || result.retcode == TRADE_RETCODE_PLACED || result.retcode == TRADE_RETCODE_DONE_PARTIAL);
   if(!ok && result.retcode == TRADE_RETCODE_NO_CHANGES)
      ok = true;
   string body = StringFormat("\"retcode\":%u,\"order\":\"%I64u\",\"deal\":\"%I64u\",\"price\":%s,\"volume\":%s", result.retcode, result.order, result.deal, N(result.price, 8), N(result.volume, 8));
   if(ok)
      return "{\"ok\":true," + body + "}";
   string message = result.retcode != 0 ? RetcodeText(result.retcode) : ErrorText(GetLastError());
   if(result.comment != "" && StringFind(message, result.comment) < 0)
      message += " (" + result.comment + ")";
   return "{\"ok\":false,\"code\":\"" + IntegerToString(result.retcode) + "\",\"error\":" + Q(message) + "," + body + "}";
  }

string PlaceOrder(const Request &r)
  {
   string s = Get(r, "symbol"), side = Get(r, "side"), kind = Get(r, "type", "market");
   if(!SymbolSelect(s, true))
      return Failure("symbol", "No such symbol: " + s);
   double volume = GetNumber(r, "volume");
   string bad = BadVolume(s, volume);
   if(bad != "")
      return Failure("volume", bad);
   if(side != "buy" && side != "sell")
      return Failure("side", "The side must be buy or sell.");
   bool buy = side == "buy";
   MqlTradeRequest t;
   ZeroMemory(t);
   t.symbol = s;
   t.volume = volume;
   t.magic = InpMagic;
   t.deviation = (ulong)StringToInteger(Get(r, "deviation", IntegerToString(InpDeviation)));
   t.sl = Price(s, GetNumber(r, "sl"));
   t.tp = Price(s, GetNumber(r, "tp"));
   t.comment = StringSubstr(Get(r, "comment"), 0, 27);
   if(kind == "market")
     {
      MqlTick tick;
      if(!SymbolInfoTick(s, tick) || tick.ask <= 0 || tick.bid <= 0)
         return Failure("price", "There is no price for " + s + " yet.");
      t.action = TRADE_ACTION_DEAL;
      t.type = buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
      t.price = buy ? tick.ask : tick.bid;
      t.type_filling = Filling(s);
     }
   else
     {
      t.action = TRADE_ACTION_PENDING;
      t.price = Price(s, GetNumber(r, "price"));
      if(t.price <= 0)
         return Failure("price", "A pending order needs a price.");
      if(kind == "limit")
         t.type = buy ? ORDER_TYPE_BUY_LIMIT : ORDER_TYPE_SELL_LIMIT;
      else if(kind == "stop")
         t.type = buy ? ORDER_TYPE_BUY_STOP : ORDER_TYPE_SELL_STOP;
      else if(kind == "stopLimit")
        {
         t.type = buy ? ORDER_TYPE_BUY_STOP_LIMIT : ORDER_TYPE_SELL_STOP_LIMIT;
         t.stoplimit = Price(s, GetNumber(r, "limit"));
        }
      else
         return Failure("type", "Unknown kind of order: " + kind);
      t.type_filling = ORDER_FILLING_RETURN;
      long expires = StringToInteger(Get(r, "expires", "0"));
      t.type_time = expires > 0 ? ORDER_TIME_SPECIFIED : ORDER_TIME_GTC;
      t.expiration = (datetime)expires;
     }
   return Send(t);
  }

string ModifyOrder(const Request &r)
  {
   ulong ticket = (ulong)StringToInteger(Get(r, "ticket"));
   if(!OrderSelect(ticket))
      return Failure("gone", "That order is no longer working.");
   string s = OrderGetString(ORDER_SYMBOL);
   MqlTradeRequest t;
   ZeroMemory(t);
   t.action = TRADE_ACTION_MODIFY;
   t.order = ticket;
   t.symbol = s;
   t.price = Get(r, "price") != "" ? Price(s, GetNumber(r, "price")) : OrderGetDouble(ORDER_PRICE_OPEN);
   t.sl = Get(r, "sl") != "" ? Price(s, GetNumber(r, "sl")) : OrderGetDouble(ORDER_SL);
   t.tp = Get(r, "tp") != "" ? Price(s, GetNumber(r, "tp")) : OrderGetDouble(ORDER_TP);
   t.stoplimit = Get(r, "limit") != "" ? Price(s, GetNumber(r, "limit")) : OrderGetDouble(ORDER_PRICE_STOPLIMIT);
   t.type_time = (ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME);
   t.expiration = (datetime)OrderGetInteger(ORDER_TIME_EXPIRATION);
   return Send(t);
  }

string CancelOrder(const Request &r)
  {
   ulong ticket = (ulong)StringToInteger(Get(r, "ticket"));
   if(!OrderSelect(ticket))
      return Failure("gone", "That order is no longer working.");
   MqlTradeRequest t;
   ZeroMemory(t);
   t.action = TRADE_ACTION_REMOVE;
   t.order = ticket;
   return Send(t);
  }

string ProtectPosition(const Request &r)
  {
   ulong ticket = (ulong)StringToInteger(Get(r, "ticket"));
   if(!PositionSelectByTicket(ticket))
      return Failure("gone", "That position is already closed.");
   string s = PositionGetString(POSITION_SYMBOL);
   MqlTradeRequest t;
   ZeroMemory(t);
   t.action = TRADE_ACTION_SLTP;
   t.position = ticket;
   t.symbol = s;
   t.magic = InpMagic;
   t.sl = Get(r, "sl") != "" ? Price(s, GetNumber(r, "sl")) : PositionGetDouble(POSITION_SL);
   t.tp = Get(r, "tp") != "" ? Price(s, GetNumber(r, "tp")) : PositionGetDouble(POSITION_TP);
   return Send(t);
  }

//--- closes "volume" lots of a position, or all of it; with "reverse", then opens the same size the other way
string ClosePosition(const Request &r, const bool reverse)
  {
   ulong ticket = (ulong)StringToInteger(Get(r, "ticket"));
   if(!PositionSelectByTicket(ticket))
      return Failure("gone", "That position is already closed.");
   string s = PositionGetString(POSITION_SYMBOL);
   bool buy = PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY;
   double held = PositionGetDouble(POSITION_VOLUME), volume = GetNumber(r, "volume");
   if(volume <= 0 || volume > held || reverse)
      volume = held;
   if(volume < held)
     {
      string bad = BadVolume(s, volume);
      if(bad != "")
         return Failure("volume", bad);
     }
   MqlTick tick;
   if(!SymbolInfoTick(s, tick) || tick.ask <= 0 || tick.bid <= 0)
      return Failure("price", "There is no price for " + s + " yet.");
   MqlTradeRequest t;
   ZeroMemory(t);
   t.action = TRADE_ACTION_DEAL;
   t.position = ticket;
   t.symbol = s;
   t.volume = volume;
   t.magic = InpMagic;
   t.deviation = InpDeviation;
   t.type = buy ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
   t.price = buy ? tick.bid : tick.ask;
   t.type_filling = Filling(s);
   double most = SymbolInfoDouble(s, SYMBOL_VOLUME_MAX);
   if(volume > most)
      t.volume = most;
   string result = Send(t);
   if(!reverse || StringFind(result, "{\"ok\":true") != 0)
      return result;
   if(PositionSelectByTicket(ticket))
      return Failure("partial", "The position was closed only in part, so nothing was opened the other way.");
   t.position = 0;
   if(SymbolInfoTick(s, tick))
      t.price = buy ? tick.bid : tick.ask;
   string opened = Send(t);
   if(StringFind(opened, "{\"ok\":true") != 0)
      return Failure("reverse", "The position was closed, but the one the other way was refused.");
   return opened;
  }

string RetcodeText(const uint code)
  {
   switch(code)
     {
      case TRADE_RETCODE_REQUOTE:            return "The price moved: requote.";
      case TRADE_RETCODE_REJECT:             return "The broker rejected the request.";
      case TRADE_RETCODE_CANCEL:             return "The request was cancelled.";
      case TRADE_RETCODE_ERROR:              return "The request failed.";
      case TRADE_RETCODE_TIMEOUT:            return "The trade server did not answer in time. Check the positions before sending it again.";
      case TRADE_RETCODE_INVALID:            return "The request is not valid.";
      case TRADE_RETCODE_INVALID_VOLUME:     return "The volume is not valid.";
      case TRADE_RETCODE_INVALID_PRICE:      return "The price is not valid.";
      case TRADE_RETCODE_INVALID_STOPS:      return "The stop loss or take profit is not valid (wrong side, or too close to the price).";
      case TRADE_RETCODE_TRADE_DISABLED:     return "Trading is disabled.";
      case TRADE_RETCODE_MARKET_CLOSED:      return "The market is closed.";
      case TRADE_RETCODE_NO_MONEY:           return "Not enough free margin.";
      case TRADE_RETCODE_PRICE_CHANGED:      return "The price changed.";
      case TRADE_RETCODE_PRICE_OFF:          return "There are no quotes to work with.";
      case TRADE_RETCODE_INVALID_EXPIRATION: return "The expiry is not valid.";
      case TRADE_RETCODE_ORDER_CHANGED:      return "The order changed meanwhile.";
      case TRADE_RETCODE_TOO_MANY_REQUESTS:  return "Too many requests.";
      case TRADE_RETCODE_SERVER_DISABLES_AT: return "The broker disabled algo trading.";
      case TRADE_RETCODE_CLIENT_DISABLES_AT: return "Algo trading is switched off in MetaTrader.";
      case TRADE_RETCODE_LOCKED:             return "The request is locked for processing.";
      case TRADE_RETCODE_FROZEN:             return "The order or position is frozen: too close to the price.";
      case TRADE_RETCODE_INVALID_FILL:       return "The filling type is not supported.";
      case TRADE_RETCODE_CONNECTION:         return "No connection to the trade server.";
      case TRADE_RETCODE_ONLY_REAL:          return "Only for real accounts.";
      case TRADE_RETCODE_LIMIT_ORDERS:       return "The limit of pending orders is reached.";
      case TRADE_RETCODE_LIMIT_VOLUME:       return "The volume limit of this symbol is reached.";
      case TRADE_RETCODE_INVALID_ORDER:      return "The order is not valid.";
      case TRADE_RETCODE_POSITION_CLOSED:    return "That position is already closed.";
      case TRADE_RETCODE_LONG_ONLY:          return "Only buying is allowed on this symbol.";
      case TRADE_RETCODE_SHORT_ONLY:         return "Only selling is allowed on this symbol.";
      case TRADE_RETCODE_CLOSE_ONLY:         return "Only closing is allowed on this symbol.";
     }
   return "MetaTrader refused the request.";
  }

string ErrorText(const int code) { return "MetaTrader error " + IntegerToString(code); }

//+------------------------------------------------------------------+
//| What is true now                                                 |
//+------------------------------------------------------------------+
void WriteLive(const bool now)
  {
   ulong clock = GetTickCount64();
   if(!now && clock - g_lastLook < LIVE_MS)
      return;
   g_lastLook = clock;
   string text = Live();
   if(text == g_last && clock - g_lastWrite < HEARTBEAT_MS)
      return;
   g_last = text;
   g_lastWrite = clock;
   g_count++;
   WriteOut("live.json", StringFormat("{\"n\":%I64d,\"time\":%I64d,\"clock\":%I64d,%s}", g_count, (long)TimeGMT(), (long)TimeTradeServer(), text));
  }

string Live()
  {
   bool connected = TerminalInfoInteger(TERMINAL_CONNECTED) != 0;
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   string t = "\"connected\":" + B(connected) + ",\"trading\":" + Q(connected && login > 0 ? WhyNoTrading() : "") + ",\"server\":" + IntegerToString((long)TimeCurrent());
   t += StringFormat(",\"account\":{\"login\":\"%I64d\",\"name\":%s,\"server\":%s,\"company\":%s,\"currency\":%s,\"digits\":%d,\"demo\":%s,\"hedging\":%s,\"leverage\":%I64d",
                     login, Q(AccountInfoString(ACCOUNT_NAME)), Q(AccountInfoString(ACCOUNT_SERVER)), Q(AccountInfoString(ACCOUNT_COMPANY)), Q(AccountInfoString(ACCOUNT_CURRENCY)), (int)AccountInfoInteger(ACCOUNT_CURRENCY_DIGITS),
                     B(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_REAL), B(AccountInfoInteger(ACCOUNT_MARGIN_MODE) == ACCOUNT_MARGIN_MODE_RETAIL_HEDGING), AccountInfoInteger(ACCOUNT_LEVERAGE));
   t += StringFormat(",\"balance\":%s,\"credit\":%s,\"equity\":%s,\"profit\":%s,\"margin\":%s,\"free\":%s,\"level\":%s}",
                     N(AccountInfoDouble(ACCOUNT_BALANCE), 2), N(AccountInfoDouble(ACCOUNT_CREDIT), 2), N(AccountInfoDouble(ACCOUNT_EQUITY), 2), N(AccountInfoDouble(ACCOUNT_PROFIT), 2),
                     N(AccountInfoDouble(ACCOUNT_MARGIN), 2), N(AccountInfoDouble(ACCOUNT_MARGIN_FREE), 2), N(AccountInfoDouble(ACCOUNT_MARGIN_LEVEL), 2));

   t += ",\"positions\":[";
   int total = PositionsTotal();
   int written = 0;
   for(int i = 0; i < total; i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      t += StringFormat("%s{\"ticket\":\"%I64u\",\"symbol\":%s,\"side\":\"%s\",\"volume\":%s,\"open\":%s,\"price\":%s,\"sl\":%s,\"tp\":%s,\"profit\":%s,\"swap\":%s,\"time\":%I64d}",
                        written++ > 0 ? "," : "", ticket, Q(PositionGetString(POSITION_SYMBOL)), PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "buy" : "sell",
                        N(PositionGetDouble(POSITION_VOLUME), 8), N(PositionGetDouble(POSITION_PRICE_OPEN), 8), N(PositionGetDouble(POSITION_PRICE_CURRENT), 8), N(PositionGetDouble(POSITION_SL), 8), N(PositionGetDouble(POSITION_TP), 8),
                        N(PositionGetDouble(POSITION_PROFIT), 2), N(PositionGetDouble(POSITION_SWAP), 2), PositionGetInteger(POSITION_TIME_MSC));
     }

   t += "],\"orders\":[";
   total = OrdersTotal();
   written = 0;
   for(int i = 0; i < total; i++)
     {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0)
         continue;
      string kind = "", side = "buy";
      switch((ENUM_ORDER_TYPE)OrderGetInteger(ORDER_TYPE))
        {
         case ORDER_TYPE_BUY_LIMIT:       kind = "limit"; break;
         case ORDER_TYPE_BUY_STOP:        kind = "stop"; break;
         case ORDER_TYPE_BUY_STOP_LIMIT:  kind = "stopLimit"; break;
         case ORDER_TYPE_SELL_LIMIT:      kind = "limit"; side = "sell"; break;
         case ORDER_TYPE_SELL_STOP:       kind = "stop"; side = "sell"; break;
         case ORDER_TYPE_SELL_STOP_LIMIT: kind = "stopLimit"; side = "sell"; break;
        }
      if(kind == "")
         continue;                       // a market order on its way: it becomes a position
      t += StringFormat("%s{\"ticket\":\"%I64u\",\"symbol\":%s,\"side\":\"%s\",\"type\":\"%s\",\"volume\":%s,\"initial\":%s,\"price\":%s,\"limit\":%s,\"sl\":%s,\"tp\":%s,\"time\":%I64d}",
                        written++ > 0 ? "," : "", ticket, Q(OrderGetString(ORDER_SYMBOL)), side, kind, N(OrderGetDouble(ORDER_VOLUME_CURRENT), 8), N(OrderGetDouble(ORDER_VOLUME_INITIAL), 8),
                        N(OrderGetDouble(ORDER_PRICE_OPEN), 8), N(OrderGetDouble(ORDER_PRICE_STOPLIMIT), 8), N(OrderGetDouble(ORDER_SL), 8), N(OrderGetDouble(ORDER_TP), 8), OrderGetInteger(ORDER_TIME_SETUP_MSC));
     }

   t += "],\"quotes\":[";
   for(int i = 0; i < ArraySize(g_symbols); i++)
     {
      MqlTick tick;
      ZeroMemory(tick);
      string s = g_symbols[i];
      SymbolInfoTick(s, tick);
      int digits = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
      t += (i > 0 ? "," : "") + StringFormat("[%s,%s,%s,%s,%I64d]", Q(s), N(tick.bid, digits), N(tick.ask, digits), N(tick.last, digits), tick.time_msc);
     }

   t += "],\"bars\":[";
   for(int i = 0; i < ArraySize(g_series); i++)
     {
      MqlRates rates[];
      ArraySetAsSeries(rates, false);
      string s = g_series[i].symbol;
      int copied = CopyRates(s, g_series[i].tf, 0, 2, rates);
      int digits = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
      t += (i > 0 ? "," : "") + "[" + Q(s) + ",\"" + g_series[i].tfName + "\"";
      for(int k = 0; k < copied; k++)
         t += "," + Bar(rates[k], digits);
      t += "]";
     }
   return t + "]";
  }
//+------------------------------------------------------------------+
