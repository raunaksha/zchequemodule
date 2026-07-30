/*global QUnit*/

sap.ui.define([
	"zchequemodule/controller/chequemodule.controller"
], function (Controller) {
	"use strict";

	QUnit.module("chequemodule Controller");

	QUnit.test("I should test the chequemodule controller", function (assert) {
		var oAppController = new Controller();
		oAppController.onInit();
		assert.ok(oAppController);
	});

});
