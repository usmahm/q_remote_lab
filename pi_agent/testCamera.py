import cv2
cap = cv2.VideoCapture(0) # 0 is the camera ID
while True:
    ret, frame = cap.read()
    cv2.imshow('USB Camera', frame)
    if cv2.waitKey(1) & 0xFF == ord('q'):
        break
cap.release()
cv2.destroyAllWindows()
