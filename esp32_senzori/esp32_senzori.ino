#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <DHT.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ESP32Servo.h>

// ===================== CONFIGUREAZA AICI =====================
const char* WIFI_SSID     = "Maria_Net";       
const char* WIFI_PASSWORD = "12345678912";     
const char* SERVER_IP     = "192.168.1.100";   
const int   SERVER_PORT   = 5001;
// =============================================================

#define DHTPIN       4
#define DHTTYPE      DHT22
#define MC38_PIN     5
#define BUZZER_PIN   13
#define SERVO_PIN    14  

LiquidCrystal_I2C lcd(0x27, 16, 2);
DHT dht(DHTPIN, DHTTYPE);
Servo myServo;           

unsigned long timpAnteriorEcran = 0;
const long    intervalEcran     = 3000;
int           stadiuEcran       = 0;   

unsigned long timpAnteriorBuzzer = 0;
const long    intervalBuzzer     = 500;
bool          stareBuzzer        = false;

unsigned long timpAnteriorHTTP     = 0;
const long    intervalHTTP         = 3000;  

unsigned long timpAnteriorPollLock = 0;
const long    intervalPollLock     = 3000; 

float  lastTemp = NAN;
float  lastHum  = NAN;
String lastDoor = "unknown";

String sensorUrl;
String lockUrl;

void connectWiFi() {
  Serial.print("Conectare la WiFi: ");
  Serial.println(WIFI_SSID);

  lcd.clear();
  delay(50);
  lcd.setCursor(0, 0);
  lcd.print("Conectare WiFi..");

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 30) {
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\nWiFi conectat!");
    Serial.print("IP ESP32: ");
    Serial.println(WiFi.localIP());

    lcd.clear();
    delay(50);
    lcd.setCursor(0, 0);
    lcd.print("WiFi OK!");
    lcd.setCursor(0, 1);
    lcd.print(WiFi.localIP().toString());
    delay(1500);
    lcd.clear();
  } else {
    Serial.println("\nERORARE: WiFi esuat! Continua offline.");
    lcd.clear();
    delay(50);
    lcd.setCursor(0, 0);
    lcd.print("WiFi EROARE!");
    lcd.setCursor(0, 1);
    lcd.print("Mod offline...");
    delay(2000);
    lcd.clear();
  }
}

// Trimite temperatura, umiditatea si starea usii la Flask
void sendSensors() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (isnan(lastTemp) || isnan(lastHum)) return;

  HTTPClient http;
  http.begin(sensorUrl);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(5000);

  String payload = "{\"temperature\":" + String(lastTemp, 1) +
                   ",\"humidity\":"    + String(lastHum, 1)  +
                   ",\"door\":\""      + lastDoor + "\"}";

  Serial.print("[HTTP] POST senzori: ");
  Serial.println(payload);

  int code = http.POST(payload);
  if (code == 200) {
    Serial.println("  ✓ Date trimise cu succes");
  } else if (code < 0) {
    Serial.printf("  ✗ Eroare conexiune: %s\n", HTTPClient::errorToString(code).c_str());
  } else {
    Serial.printf("  ✗ HTTP %d\n", code);
  }
  http.end();
}

// Sondează /api/lock pentru comenzi de la dashboard și acționează servomotorul
void pollLock() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.begin(lockUrl);
  http.setTimeout(3000);

  int code = http.GET();
  if (code == 200) {
    String body = http.getString();
    if (body.indexOf("unlocked") >= 0) {
      Serial.println("  [Lock] Comanda primita: DEBLOCAT (180 grade)");
      myServo.write(180); // Deschide iala
    } else {
      Serial.println("  [Lock] Comanda primita: BLOCAT (90 grade)");
      myServo.write(90);  // Închide iala
    }
  }
  http.end();
}

void setup() {
  Serial.begin(115200);

  // Setare pini
  pinMode(MC38_PIN, INPUT_PULLUP);
  pinMode(BUZZER_PIN, OUTPUT);

  // Atașare servomotor și setare poziție inițială (Blocat - 90 grade)
  myServo.attach(SERVO_PIN);
  myServo.write(90); 

  // Pornire LCD I2C
  Wire.begin();
  dht.begin();
  lcd.init();
  lcd.backlight();

  // Mesaj de pornire
  lcd.setCursor(0, 0);
  lcd.print("Frigider");
  lcd.setCursor(0, 1);
  lcd.print("Sistem Pornit..");
  delay(2000);
  lcd.clear();

  // Conectare WiFi
  connectWiFi();

  // Construieste URL-urile
  sensorUrl = String("http://") + SERVER_IP + ":" + SERVER_PORT + "/api/sensors";
  lockUrl   = String("http://") + SERVER_IP + ":" + SERVER_PORT + "/api/lock";

  Serial.println("Server senzori: " + sensorUrl);
  Serial.println("Gata!\n");
}

void loop() {
  unsigned long timpCurent = millis();

  // Reconectare WiFi daca s-a pierdut (verifica o data la 30s)
  if (WiFi.status() != WL_CONNECTED) {
    static unsigned long lastReconnect = 0;
    if (timpCurent - lastReconnect > 30000) {
      lastReconnect = timpCurent;
      Serial.println("WiFi pierdut, reconectare...");
      connectWiFi();
    }
  }

  int stareUsa = digitalRead(MC38_PIN);
  lastDoor = (stareUsa == LOW) ? "closed" : "open";

  if (stareUsa == HIGH) {
    // Usa deschisa: buzzer intermitent
    if (timpCurent - timpAnteriorBuzzer >= intervalBuzzer) {
      timpAnteriorBuzzer = timpCurent;
      stareBuzzer = !stareBuzzer;
      digitalWrite(BUZZER_PIN, stareBuzzer ? HIGH : LOW);
    }
  } else {
    // Usa inchisa: opreste buzzerul
    digitalWrite(BUZZER_PIN, LOW);
    stareBuzzer = false;
  }

  if (timpCurent - timpAnteriorEcran >= intervalEcran) {
    timpAnteriorEcran = timpCurent;
    lcd.clear();
    delay(50); // asteapta LCD sa termine operatia de stergere

    if (stadiuEcran == 0) {
      // ECRANUL 1: Temperatură și Umiditate
      float t = dht.readTemperature();
      float h = dht.readHumidity();

      if (isnan(t) || isnan(h)) {
        lcd.setCursor(0, 0);
        lcd.print("Eroare DHT22!");
      } else {
        lastTemp = t;  // salveaza pentru HTTP
        lastHum  = h;

        lcd.setCursor(0, 0);
        lcd.print("Temp: ");
        lcd.print(t, 1);
        lcd.print(" C");

        lcd.setCursor(0, 1);
        lcd.print("Umid: ");
        lcd.print(h, 1);
        lcd.print(" %");
      }
      stadiuEcran = 1;

    } else if (stadiuEcran == 1) {
      // ECRANUL 2: Starea Ușii
      lcd.setCursor(0, 0);
      lcd.print("Status Usa:");
      lcd.setCursor(0, 1);
      lcd.print(stareUsa == LOW ? "INCHISA" : "DESCHISA/ALARMA!");
      stadiuEcran = 0;
    }
  }

  if (timpCurent - timpAnteriorHTTP >= intervalHTTP) {
    timpAnteriorHTTP = timpCurent;
    sendSensors();
  }

  if (timpCurent - timpAnteriorPollLock >= intervalPollLock) {
    timpAnteriorPollLock = timpCurent;
    pollLock();
  }
}