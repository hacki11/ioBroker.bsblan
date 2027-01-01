# Older changes
## 0.3.2
* Support dot-separated parameter ids like `20200.0`, `20200.1`. `.0` is omitted from object view as it is also omitted in the bsb_lan response.

## 0.3.1
* Code Quality Improvements

## 0.3.0
* Add support for BSB_LAN 2.x
* BREAKING: Names of 24h Average values changed (e.g. Außentemperatur_(8700) => 24h Durchschnittswert. Außentemperatur_(20050))

## 0.2.2
* Replace invalid characters: https://github.com/ioBroker/ioBroker.js-controller/issues/198

## 0.2.1
* Fix write issue with new bsb_lan2 firmware

## 0.2.0
* Add 24h averages (needs BSB_LAN FW 1.1)

## 0.1.2
* Support INF interface for setting external room temperatures

## 0.1.1
* Support unit micro
* Made robust against invalid or non existing IDs

## 0.1.0
* Support write access

## 0.0.3
* dynamically create states
* IDs without whitespaces
* add textarea for configuration

## 0.0.1
* (hacki11) initial release
