from ultralytics import YOLO
import cv2

model = YOLO("runs/detect/train/weights/best.pt")

cap = cv2.VideoCapture(0)
cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

# retine ultimele detectii pentru stabilizare
detectii_anterioare = []
STABILIZARE = 3  # mediaza pe 3 cadre

while True:
    ret, frame = cap.read()
    if not ret:
        break

    results = model(frame, conf=0.4, verbose=False)
    detectii_curente = []

    for box in results[0].boxes:
        x1, y1, x2, y2 = map(int, box.xyxy[0])
        cls = int(box.cls[0])
        conf = float(box.conf[0])
        nume = model.names[cls]
        detectii_curente.append((x1, y1, x2, y2, nume, conf))

    detectii_anterioare.append(detectii_curente)
    if len(detectii_anterioare) > STABILIZARE:
        detectii_anterioare.pop(0)

    # deseneaza pe frame
    for detectie in detectii_curente:
        x1, y1, x2, y2, nume, conf = detectie

        # dreptunghi verde
        cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 200, 0), 2)

        # eticheta cu nume si confidence
        eticheta = f"{nume} {conf:.0%}"
        cv2.rectangle(frame, (x1, y1-25), (x1+len(eticheta)*11, y1), (0, 200, 0), -1)
        cv2.putText(frame, eticheta, (x1+3, y1-7),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)

    # numar alimente detectate
    cv2.putText(frame, f"Detectate: {len(detectii_curente)}", (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 200, 0), 2)

    cv2.imshow("Frigider - Monitor Inteligent", frame)

    if cv2.waitKey(1) == ord('q'):
        break

cap.release()
cv2.destroyAllWindows()