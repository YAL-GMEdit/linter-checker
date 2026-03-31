(function() {
	//
	const Preferences = $gmedit["ui.Preferences"];
	const ChromeTabs = $gmedit["ui.ChromeTabs"];
	const ProjectProperties = $gmedit["ui.project.ProjectProperties"];
	const GmlLinter = $gmedit["parsers.linter.GmlLinter"];
	const GmlFile = $gmedit["gml.file.GmlFile"];

	const doubleClickEvent = new MouseEvent("dblclick");

	//
	let aceCommands = [];
	let palCommands = [];
	//
	let wantCheck = false;
	let wantWarnTokens = new Map();
	let allowWarnTokens = new Map();
	function loadConfig(project) {
		let props = project.properties.linterChecker ?? {};
		wantCheck = props.validate;
		/**
		 * @param {Map} map
		 * @param {String} str
		 */
		function loadTokens(map, str) {
			map.clear();
			if (str == null) return;
			str.replace(/\S+/g, function(word) {
				map.set("comment.doc.line.startswith_" + word, true);
			});
		}
		loadTokens(wantWarnTokens, props.wantWarnTokens);
		loadTokens(allowWarnTokens, props.allowWarnTokens);
	}
	//
	function check(file) {
		let session = file.getAceSession();
		if (!session) return;
		
		let haveWarns = session.getAnnotations();
		let haveWarnMap = Object.create(null);
		for (let warn of haveWarns) haveWarnMap[warn.row] = warn;
		
		let iter = new AceTokenIterator(session, 0, 0);
		let tk = iter.getCurrentToken();
		let wantWarns = [];
		let wantWarnMap = Object.create(null);
		let allowWarnMap = Object.create(null);
		for (; tk != null; tk = iter.stepForward()) {
			if (wantWarnTokens.has(tk.type)) {
				let pos = iter.getCurrentTokenPosition();
				let wp = { text: tk.value, row: pos.row }
				wantWarnMap[pos.row] = wp;
				wantWarns.push(wp);
			} else if (allowWarnTokens.has(tk.type)) {
				let pos = iter.getCurrentTokenPosition();
				let wp = { text: tk.value, row: pos.row }
				wantWarnMap[pos.row] = wp;
			}
		}
		
		for (let warn of wantWarns) {
			if (haveWarnMap[warn.row]) continue;
			console.warn("Expected a warning at row " + (warn.row + 1) + ' of "' + file.name + '" but didn\'t get one: ' + warn.text);
		}
		for (let warn of haveWarns) {
			if (wantWarnMap[warn.row] || allowWarnMap[warn.row]) continue;
			console.warn("Didn't expect a warning at row " + (warn.row + 1) + ' of "' + file.name + '" but got one: ' + warn.text);
		}
	}
	//
	let runFor_base = null;
	let runQueue = [];
	let isRunningAll = false;
	const projectNameDiv = document.getElementById("project-name");
	let previousProjectName = null;
	function runNext() {
		let next = runQueue.shift();
		if (next == null) {
			console.log("Done!");
			isRunningAll = false;
			return;
		}
		let nextPath = next.getAttribute("data-full-path");
		let hasTab = false;
		for (let tab of ChromeTabs.getTabs()) {
			if (tab.gmlFile?.path == nextPath) {
				hasTab = true;
				break;
			}
		}

		if($gmedit["ui.Preferences"].current.singleClickOpen) {
			next.click();
		} else {
			next.dispatchEvent(doubleClickEvent);
		}
	
		if (hasTab) setTimeout(() => {
			GmlFile.current.save();
		});
	}
	function runFor_hook(editor) {
		runFor_base.apply(this, arguments);
		if (isRunningAll) setTimeout(() => {
			editor.file.tabEl.querySelector(".chrome-tab-close").click();
			setTimeout(() => {
				runNext();
			}, 50);
		}, 250);
	}
	function testOpenCloseAll() {
		if (runFor_base == null) {
			runFor_base = GmlLinter.runFor;
			GmlLinter.runFor = runFor_hook;
		}
		previousProjectName = projectNameDiv.innerHTML;
		runQueue.length = 0;
		let treeView = $gmedit["ui.treeview.TreeView"].element;
		function add(query) {
			for (let el of treeView.querySelectorAll(query)) runQueue.push(el);
		}
		add('.item[data-kind="script"]');
		add('.item[data-kind="object"]');
		console.log("Testing " + runQueue.length + " items...");
		isRunningAll = true;
		runNext();
	}
	//
	function init() {
		GMEdit.on("projectOpen", (e) => {
			loadConfig(e.project)
		});
		GMEdit.on("fileOpen", (e) => {
			if (wantCheck) setTimeout(() => {
				if (GmlFile.current == e.file) check(e.file);
			}, 100);
		});
		GMEdit.on("fileSave", (e) => {
			if (wantCheck) check(e.file);
		});
		//
		aceCommands = [{
			name: "testOpenCloseAll",
			exec: function(editor) {
				testOpenCloseAll(editor);
			}
		}];
		palCommands = [{
			name: "Test: Open-close all code resources",
			exec: "testOpenCloseAll",
			title: ""
		}];
		for (var i = 0; i < aceCommands.length; i++) {
			AceCommands.add(aceCommands[i]);
		}
		for (var i = 0; i < palCommands.length; i++) {
			AceCommands.addToPalette(palCommands[i]);
		}
	}
	//
	GMEdit.register("linter-checker", {
		init: init,
		buildProjectProperties: (group, project) => {
			//
			let update = (fun) => {
				let properties = project.properties;
				let json = properties.linterChecker;
				if (json == null) json = properties.linterChecker = {};
				fun(json);
				ProjectProperties.save(project, project.properties);
				loadConfig(project);
			}
			let curr = project.properties.linterChecker ?? {};
			//
			Preferences.addCheckbox(group,
				"Validate on save",
				curr.validate,
			(val) => {
				update(q => {
					q.validate = val;
				});
			});
			//
			function codeSnip(text) {
				const e = document.createElement("code");
				e.append(text);
				return e;
			}
			//
			const wantWarnCtr = Preferences.addInput(group,
				"Prefixes for required warnings",
				curr.wantWarnTokens ?? "",
			(val) => {
				update(q => {
					q.wantWarnTokens = val;
				});
			});
			const wantWarnLegend = wantWarnCtr.querySelector("label");
			wantWarnLegend.append(
				" (e.g. ",
				codeSnip("want_warn"),
				" for ",
				codeSnip("///want_warn"),
				")"
			);
			wantWarnCtr.querySelector("input").placeholder = "want_warn";
			//
			const allowWarnCtr = Preferences.addInput(group,
				"Prefixes for allowed warnings (same as above)",
				curr.allowWarnTokens ?? "",
			(val) => {
				update(q => {
					q.allowWarnTokens = val;
				});
			});
		},
		cleanup: function() {
			for (var i = 0; i < aceCommands.length; i++) {
				AceCommands.remove(aceCommands[i]);
			}
			for (var i = 0; i < palCommands.length; i++) {
				AceCommands.removeFromPalette(palCommands[i]);
			}
		}
	});
})();
