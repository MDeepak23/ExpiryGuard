import os
from flask import Flask, request, jsonify
from waitress import serve
from model import forecast

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 131072


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/forecast")
def predict():
    try:
        body = request.get_json()
        return jsonify(forecast(body["rows"], body["horizon"]))
    except (TypeError, KeyError, ValueError, OverflowError):
        return {"error": "Check daily observations and horizon"}, 400


if __name__ == "__main__":
    serve(app, host="127.0.0.1", port=int(os.getenv("ML_PORT", "5055")), threads=3)
