/**
 * Plugin: field-guide (Field Tools Guide, under Help & User Manual)
 * plugins/help/field-guide.js
 *
 * Step-by-step help for the Field to Finish tools. Content is inline for the same reason as help.js:
 * the app also runs from file://, where nothing can be fetched. Each tool links to its own section
 * through window.FieldGuide.open(topic); tests/field-guide.test.js keeps the two in step.
 */
(function () {
    "use strict";

    const MANIFEST = {
        name: "field-guide", version: "1.0.0", tab: "tab-field-guide", icon: "fa-book-open", tier: "Free", dependencies: [],
        description: "Step-by-step help for the Field to Finish tools: what to load, what each result means, and what to do when something fails."
    };
    const table = (head, rows) => `<table class="help-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const wrong = rows => `<h4>If something is wrong</h4>` + table(["You see", "Do this"], rows);
    const steps = list => `<h4>Steps</h4><ol>${list.map(s => `<li>${s}</li>`).join("")}</ol>`;
    const bullets = list => `<ul>${list.map(s => `<li>${s}</li>`).join("")}</ul>`;

    const SECTIONS = [
        {
            id: "start", title: "A day with the field tools", html: `
                <p>These seven tools cover the work between the data collector and the Civil 3D drawing. Each one works alone, so use only what the job needs.</p>
                ${table(["When", "Tool", "What it does"], [
        ["Before staking", "Stakeout &amp; Cut Sheets", "Makes offset stakes along an alignment for the collector"],
        ["On site", "Field COGO", "Inverse, intersections, resection, curves and areas"],
        ["On site", "Field Map Export", "Puts points on a phone map and walks you toward one"],
        ["Before leaving the site", "Field Check", "Finds bad codes, missed line ends, elevation busts and failed check shots while the crew can still reshoot"],
        ["After GNSS work on local control", "Site Localization", "Fits the GNSS points to the site's control and tests each mark"],
        ["After a level run", "Level Notes", "Reduces the notes, judges the closure and puts elevations on the points"],
        ["After a traverse or network", "Network Adjust", "Adjusts the control by least squares, compass or transit rule"],
        ["Last", "Linework Editor", "Draws the coded lines; Field Check sends points straight to it"]
    ])}
                <h4>Try it first</h4>
                <p>Every tool has a <em>Load sample</em> button. The sample data is made up. Loading it replaces what is in the box.</p>
                <h4>Moving points between tools</h4>
                <p><em>Share with other tools</em> holds one set of points in this browser tab. In another field tool, press <em>Shared points</em> above a point box to bring them in. A new share replaces the last one, and reloading the page clears it, so download anything you want to keep.</p>
                <h4>Changed inputs</h4>
                <p>If you edit an input after running a tool, the old results fade and a note says to run it again. Don't use faded results.</p>
                <h4>Your responsibility</h4>
                <p>The results are aids for a surveyor's judgment. Tolerances shown when a tool opens are ordinary starting values, not FDOT requirements. Set them from your contract or the current FDOT <em>Surveying and Mapping</em> requirements, and have the surveyor in responsible charge review the results.</p>`
        },
        {
            id: "files", title: "Files, points and angles", html: `
                <h4>Point files</h4>
                <p>One point per line: <code>Point, Northing, Easting, Elevation, Description</code>. Commas, tabs, semicolons or spaces all work. Elevation and description may be blank.</p>
                ${bullets([
        "If your file is <strong>P, E, N</strong>, add a header row that names the columns. Field Check also has a column-order list.",
        "With a header row the columns can be in any order, such as <code>Point,Easting,Northing,Elevation,Description</code>.",
        "Lines starting with <code>#</code> or <code>;</code> are skipped.",
        "A line that can't be read is reported with its line number. Except in Field Check, which lists them and goes on, a tool stops until you fix it, so a point is never dropped silently.",
        "Point numbers can be letters and numbers, such as <code>CP-1</code>."
    ])}
                <h4>Angles and directions</h4>
                ${table(["Type", "Means"], [
        ["<code>45-10-20</code>, <code>45 10 20</code> or <code>45°10'20\"</code>", "Degrees, minutes, seconds"],
        ["<code>45.1722</code>", "Decimal degrees, unless you choose <em>DD.MMSS</em> in the list beside the box"],
        ["<code>N 45-10-20 E</code>", "Bearing"],
        ["<code>225-10-20</code> as a direction", "Azimuth from north, clockwise"]
    ])}
                <p>Many collectors write <code>45.1020</code> for 45°10'20\". That is DD.MMSS. Read as decimal degrees, it is wrong by about four minutes and nothing will look broken, so check this setting first.</p>
                <h4>Stations and units</h4>
                <p>Type stations as <code>12+34.56</code> or <code>1234.56</code>. The tools work in the units of your coordinates. Labels say feet; the places where US survey feet matter have a unit list. Network Adjust, Level Notes and the grid/ground tool assume feet.</p>
                <h4>Drawings</h4>
                <p>These tools don't read DWG or DXF. For an alignment, export LandXML from Civil 3D: <em>Output</em> tab, <em>Export to LandXML</em>.</p>`
        },
        {
            id: "phone", title: "Phone, tablet and desktop", html: `
                <p>All the tools are the same on every device; only the layout changes.</p>
                ${table(["Device", "Layout"], [
        ["Phone", "One column. Each table row becomes a card with the column name beside each value. Buttons are full width."],
        ["Tablet", "One column with full tables, or two columns when there is room."],
        ["Desktop", "Inputs on the left and results on the right."]
    ])}
                ${bullets([
        "Open the menu with the ☰ button at the top of a phone screen.",
        "<em>Open file</em> uses the phone's own file picker, so files in email, Drive, iCloud or Dropbox can be opened once the phone can see them.",
        "Downloads go to the phone's Downloads or Files app. From there, send them to the office or the collector.",
        "Files and points stay in the browser. Nothing is uploaded.",
        "The app works with no signal once it has been saved on the device. See <em>Working without a signal</em> below, and set it up before you leave the office."
    ])}`
        },
        {
            id: "offline", title: "Working without a signal", html: `
                <p>The whole app can run from a copy kept on your phone, tablet or computer. You can open it, reload it and use every field tool with no signal.</p>
                ${steps([
        "With a good connection, open the app in the browser you'll use on site.",
        "Open any field tool and wait until the line at the top says <strong>Works offline</strong>. The first time downloads about 3 MB.",
        "Add it to your home screen, so it opens like an app. <strong>iPhone or iPad:</strong> in Safari, tap Share, then <em>Add to Home Screen</em>. <strong>Android:</strong> in Chrome, open the ⋮ menu, then <em>Add to Home screen</em> or <em>Install app</em>. <strong>Computer:</strong> use the install button in the address bar of Chrome or Edge.",
        "Open it once from the new icon while you still have a connection, and wait for <strong>Works offline</strong> there too. On an iPhone the icon keeps its own copy, separate from Safari.",
        "Test it: turn on airplane mode, close the app and open it again."
    ])}
                <h4>Your work is saved as you go</h4>
                ${bullets([
        "What you type or open in a field tool is saved on this device within a second. The top of the tool shows when. The Field COGO tape and shared points are saved too.",
        "After a reload, or if the phone closed the page, the app opens at the tool you were using with your entries back. Results aren't saved: press the tool's button to compute them again.",
        "<em>Clear this tool</em> empties one tool and removes its saved copy. Settings such as tolerances stay.",
        "Work is saved on one device, in one browser. It isn't a backup and it doesn't follow you to another phone. Download your points at the end of the day.",
        "Use one browser tab. If the same tool is open in two, the last one you changed is the one that is kept."
    ])}
                <p>On a shared phone or tablet, clear your work before you hand it over. <button type="button" class="btn btn-secondary btn-sm" data-clear-all>Clear all saved field work</button></p>
                <h4>Updates</h4>
                <p>When there is a new version, a bar at the bottom offers <em>Update now</em>. Nothing changes until you press it, or close every tab of the app and open it again. If you're in the middle of something, press <em>Later</em>.</p>
                <h4>What still needs a signal</h4>
                ${table(["Part", "Without a signal"], [
        ["The seven field tools and this guide", "Work"],
        ["Phone GPS in Field Map Export", "Works, but the first position can take a few minutes"],
        ["Street and aerial maps behind the Linework Editor", "Don't load. The linework itself still works"],
        ["Report a problem, What's new", "Open web pages, so they need a connection"]
    ])}
                ${wrong([
        ["No <em>Works offline</em> line", "The app is being run from a copy on your own computer or office server, which doesn't use this feature. Use the public site on phones."],
        ["<em>Not ready for offline use</em>", "The download didn't finish. Reload with a good signal; it carries on from where it stopped."],
        ["<em>This browser can't save the app</em>", "Private windows can't in some browsers. Use a normal window of Safari, Chrome, Edge or Firefox."],
        ["<em>Not saved</em>", "The browser is blocking storage, or the device is full. Download your points before you close the page."],
        ["It was set up, but doesn't open without a signal", "The browser cleared the copy. Safari does this after seven days of use without a visit to the site, and any browser may when the device is full. An app on the home screen is much less likely to be cleared. Open it with a connection before each trip."]
    ])}`
        },
        {
            id: "field-check", title: "Field Check", tab: "tab-field-check", html: `
                <h4>When to use it</h4>
                <p>Before the crew leaves the site, and again before the file goes to the drawing. It looks for the mistakes that make linework draw wrong or a point unusable.</p>
                ${steps([
        "Open the field file: a point file, a Carlson <code>.rw5</code> or a Trimble JobXML <code>.jxl</code>. A raw file is converted to a point list with its GNSS quality columns, so you can see exactly what is being checked.",
        "Choose the code list: the Easy Button standard codes, the FDOT feature codes, or your own list (<code>code,L</code> for a line, <code>code,P</code> for a point, one per line).",
        "If you have a control list, load it. A check shot must have <code>CHK</code> and the control number in its description, such as <code>CHK 101</code>.",
        "Set the limits from your specification. A blank limit turns that check off.",
        "Press <em>Check the file</em>.",
        "Review the suggested code fixes. Only corrections with one clear answer are ticked for you. Press <em>Apply ticked fixes and check again</em>.",
        "Download the points, or press <em>Send to Linework Editor</em>."
    ])}
                <h4>What the results mean</h4>
                <p><strong>Errors</strong> need fixing before the points are used. <strong>Warnings</strong> are probably mistakes. <strong>Notes</strong> are often fine.</p>
                ${table(["Check", "Meaning and usual fix"], [
        ["No description", "The point won't get a layer or symbol. Add its code."],
        ["Unknown code", "Not in the chosen list. Usually a typing slip; a close match is offered as a fix. If every code is unknown, the wrong list is chosen."],
        ["Not a fixed solution", "The GNSS shot was FLOAT, DGPS or autonomous. Reshoot it."],
        ["Horizontal precision, Vertical precision, PDOP, Satellites", "The shot is outside your quality limit. Reshoot it, or use the total station."],
        ["Duplicate point number", "Two shots share a number, and most software keeps only one of them. Renumber."],
        ["Missing point numbers", "Gaps in the numbering. Check that nothing was deleted by accident."],
        ["No elevation, Zero elevation", "A 2D shot or a missed rod height. It will pull a surface to zero."],
        ["N and E swapped?, Far from the job", "The point lands miles away. Check the column order, and the typed coordinates."],
        ["Same spot shot twice", "Two shots with the same code within the same-spot distance. Delete one, or it will kink the line."],
        ["Line not started, End without begin", "A line has no <code>B</code> where one is needed."],
        ["Line restarted, Line left open", "The line before had no <code>E</code>. Usually harmless, but look for a missed shot."],
        ["Long jump", "Two shots in one line are farther apart than your limit. A missed <code>E</code> or <code>B</code> is drawing a line across the job."],
        ["One-shot line, Close with two shots", "Not enough shots to draw anything."],
        ["Curve not ended, Curve end without begin, Curve needs a middle shot", "A curve needs its begin, at least one shot on the arc, and its end."],
        ["Elevation bust", "One shot in a line sits off the grade of its neighbours by more than your limit. Check the rod height."],
        ["Check shot not compared", "The control number in the description isn't in the control list, or there is no number after CHK."],
        ["Check shot failed", "The check misses control by more than your limit. Every shot since the last good check is in doubt."]
    ])}
                <p>In the check-shot table, dN, dE and dZ are the check shot minus control.</p>
                ${wrong([
        ["GNSS quality says “not in file”", "The file has no HRMS, VRMS, PDOP or status columns, so quality was <strong>not</strong> checked. Export them, or open the raw file."],
        ["“Total-station shots … aren't reduced here”", "The RW5 file holds raw angles and distances. Export coordinates from the collector and check those."],
        ["Hundreds of unknown codes", "Choose the right code list, or paste your own."],
        ["Apply fixes is refused", "Some lines in the file couldn't be read. Correct those first so they aren't lost."],
        ["Limits look wrong for a metric job", "Limits are in the units of the file. Type them in metres."]
    ])}
                <h4>Method and limits</h4>
                <p>The coding rules are the Linework Editor's own, so what passes here draws there. Elevation busts are measured against a straight grade between the shots before and after, so real curbs, walls and ditches can be flagged. The check can't see a wrong code that is a valid code, or a shot that was never taken.</p>`
        },
        {
            id: "localize", title: "Site Localization", tab: "tab-localize", html: `
                <h4>When to use it</h4>
                <p>When the plans or the control are on a local system and the crew measured with GNSS. It shifts, rotates and, if you allow it, scales the GNSS points to fit the control. This is what collectors call a calibration or localization.</p>
                <p>If the control is already published State Plane, <strong>don't localize horizontally</strong> just to make residuals smaller. Use the fit to check the control instead.</p>
                ${steps([
        "Load the field points, including the shots on control. A shot must have the same number as its control point.",
        "Load the site control.",
        "Choose the scale. <em>Hold at 1</em> keeps the size of what you measured. <em>Solve for scale</em> is for control in ground distances when the GNSS points are grid.",
        "Choose the vertical method. <em>Shift only</em> moves every elevation the same amount. <em>Tilted plane</em> also tips the surface and needs at least three elevations; use four or more, spread around the site.",
        "Press <em>Fit to control</em> and read the control table.",
        "If one mark is bad, untick it. The fit is redone at once.",
        "Download or share the converted points, and save the report."
    ])}
                <h4>What the results mean</h4>
                ${table(["Result", "Meaning"], [
        ["Horizontal miss, dZ", "How far each control point misses after the fit"],
        ["H miss if not held, Z miss if not held", "How far the mark misses when the <em>other</em> marks set the fit. <strong>Read this one first.</strong> A bad mark drags the fit toward itself, so its ordinary miss looks smaller than it is."],
        ["n/a", "There aren't enough other marks to test this one"],
        ["Scale (ppm)", "Parts per million away from 1. Ten ppm is about 0.05 ft in a mile. A large number with GNSS usually means grid against ground, or a bad mark."],
        ["RMS", "The typical miss over all the marks held"],
        ["Outside the control", "These points are beyond the control marks. The fit is a guess out there, and gets worse with distance."]
    ])}
                ${wrong([
        ["One mark stands out", "Reshoot it. If the miss repeats, the mark has moved or its coordinate is wrong. Don't hold it."],
        ["Every mark misses by a similar amount", "Check units, the coordinate system in the collector, and rod height"],
        ["“Only two horizontal control points”", "Two marks always fit. There is no check until you tie a third."],
        ["“No point numbers are in both lists”", "Renumber the field shots to match the control"]
    ])}
                <h4>Grid and ground</h4>
                <p>State Plane distances are grid distances. A tape or total station measures ground distances. The <strong>combined factor</strong> is the grid scale factor times the elevation factor. Going from grid to ground divides by it about a base point that doesn't move.</p>
                ${bullets([
        "Enter the base point's State Plane northing and easting, the zone and the project's <strong>ellipsoid height</strong>, then press <em>Work out the factor</em>. Or type the factor from your project notes.",
        "Ellipsoid height is the NAVD 88 elevation plus the geoid height. The geoid height is negative in Florida, so an elevation of 25 ft is an ellipsoid height roughly −45 to −70 ft. Get the geoid height from NGS or your collector.",
        "Ground coordinates look like State Plane coordinates but aren't. Write the base point and the factor on the drawing."
    ])}
                <h4>Method and limits</h4>
                <p>The horizontal fit is a least-squares similarity transformation with every mark weighted the same. The vertical fit is a separate shift or plane. A plane isn't a geoid model; over a large site, apply the current geoid in the collector first.</p>`
        },
        {
            id: "stakeout", title: "Stakeout & Cut Sheets", tab: "tab-stakeout", html: `
                <h4>When to use it</h4>
                <p>Choose the task at the top; the page shows only the boxes that task needs.</p>
                ${table(["Task", "Use it to"], [
        ["Check staked points against design", "Prove the stakes are where the plans put them"],
        ["Cut sheet along an alignment", "Turn shots into station, offset, and cut or fill to a profile"],
        ["Make offset stakes", "Compute stakes at an interval, left and right, for the collector"]
    ])}
                ${steps([
        "<strong>For a stake check</strong>, load the design points and the shots. Say how the numbers match: the same number, a number plus an offset (shot 1001 checks design 1), or the nearest design point.",
        "<strong>For a cut sheet or stakes</strong>, describe the alignment. Type one PI per line as northing, easting and curve radius, with no radius on a straight bend. Or open a LandXML file and choose the alignment.",
        "Add the profile if you have one: station, elevation and vertical curve length, one line per point of vertical intersection.",
        "Cross slope is a percent from the centreline outward, the same on both sides. Down and away is negative: <code>-2</code>.",
        "Set the tolerances or the stake interval and offsets. Left offsets are negative.",
        "Press <em>Compute</em>, look at the sketch, then download."
    ])}
                <h4>What the results mean</h4>
                ${table(["Result", "Meaning"], [
        ["dN, dE", "Shot minus design"],
        ["C 0.50 / F 0.50", "Cut: the shot is above design, so dig 0.50. Fill: it is below, so add 0.50."],
        ["Pass / Fail", "Judged against your tolerance. “n/a” means there was nothing to judge."],
        ["Not staked", "Design points with no shot. Have they been missed?"],
        ["25.00 L / 25.00 R", "Offset left or right, looking up-station"],
        ["Beyond the ends", "The shot isn't beside any part of the alignment"]
    ])}
                ${wrong([
        ["“The curve … doesn't fit”", "Its tangents are longer than the distance between the PIs. Check the radius and the PI coordinates."],
        ["Stations are off by a constant", "Check the beginning station"],
        ["The sketch is mirrored or turned", "Northing and easting are swapped"],
        ["LandXML is refused for spirals", "Spirals aren't computed. Use Civil 3D for that alignment."],
        ["Every cut is off by the same amount", "Check the rod height, the datum, and whether design is finished grade or subgrade"]
    ])}
                <h4>Method and limits</h4>
                <p>Alignments are lines and circular curves. Profiles are grades and symmetrical parabolic vertical curves. Station equations, superelevation and lane-by-lane slopes aren't handled: the elevation of an offset stake is the profile grade plus one cross slope. Curve beginnings and ends always get a stake.</p>`
        },
        {
            id: "level-notes", title: "Level Notes", tab: "tab-levels", html: `
                <h4>When to use it</h4>
                <p>To reduce differential level notes, find out whether the run closed, and replace GNSS elevations with leveled ones.</p>
                ${steps([
        "Enter one row per rod reading, with the small boxes and <em>Add this row</em>, or type in the large box. The columns are <code>Point, BS, IS, FS, Known, BSD, FSD</code>.",
        "The first row is the starting benchmark, with its backsight and <strong>known elevation</strong>.",
        "A turning point has its foresight and the next backsight on the same row.",
        "A side shot (intermediate sight) has only an IS.",
        "The last row is the closing benchmark, with its foresight and known elevation. For a loop, close on the starting benchmark.",
        "Enter the backsight and foresight distances (BSD, FSD) if you have them. The class standards depend on length, so without distances they can't be scored.",
        "Choose the standard and press <em>Reduce and adjust</em>."
    ])}
                <h4>What the results mean</h4>
                ${table(["Result", "Meaning"], [
        ["ΣBS − ΣFS", "The measured change in elevation along the run"],
        ["Misclosure", "Computed elevation minus known elevation at the closing benchmark"],
        ["HI", "Height of the instrument: elevation plus backsight"],
        ["Elevation / Adjusted", "Before and after the misclosure is spread along the run. It is spread by distance when every sight has one, otherwise by setup."],
        ["Sights differ by …", "Backsight and foresight lengths aren't balanced, so collimation error and curvature don't cancel"]
    ])}
                <p>Allowable misclosure for a loop (FGCS 1984), where K is the length in kilometres:</p>
                ${table(["Class", "Allowable"], [["First order, class I", "4 mm √K"], ["First order, class II", "5 mm √K"], ["Second order, class I", "6 mm √K"], ["Second order, class II", "8 mm √K"], ["Third order", "12 mm √K (0.050 ft in one mile)"]])}
                <p>If your contract gives its own rule, such as 0.05 ft × √miles, choose <em>My own</em> and type the number.</p>
                ${wrong([
        ["The run fails", "Look for a misread foot or tenth: a misclosure near 1.00 or 0.10 is a clue. Then check the benchmark elevations. Don't use adjusted elevations from a failed run."],
        ["“Not adjusted”", "The run doesn't end on a known elevation. It is only as good as each single reading."],
        ["The standard isn't scored", "Add sight distances"]
    ])}
                <h4>Putting elevations on points</h4>
                <p>Load a point file in box 3 and press <em>Put on my points</em>. Points whose names match a leveled point get the adjusted elevation. Other points are left alone.</p>
                <h4>Method and limits</h4>
                <p>Each run between known elevations is adjusted on its own. Rod scale, collimation and refraction corrections aren't applied. Meeting the misclosure limit isn't enough by itself to call a line second order or better; that also needs the instruments and procedures of the standard.</p>`
        },
        {
            id: "net-adjust", title: "Network Adjust", tab: "tab-net-adjust", html: `
                <h4>When to use it</h4>
                <p>For horizontal control measured with a total station. Use <strong>least squares</strong> for anything with extra measurements, cross ties or more than one control point. Use the <strong>compass rule</strong> for a plain traverse when the contract or the record calls for it.</p>
                ${steps([
        "Choose the method, and what a plain decimal angle means.",
        "For least squares, type one observation per line, as in the table below.",
        "Set the standard errors: how good one measurement is with your instrument and setup.",
        "For a rule, type one leg per line and the starting coordinates. Give ending coordinates only if the traverse ends on a different known point.",
        "Press <em>Adjust</em>, then read the test, the residuals and the ellipses, in that order."
    ])}
                ${table(["Line", "Meaning", "Example"], [
        ["C", "Fixed control: name, N, E", "<code>C A 5000.000 10000.000</code>"],
        ["A", "Angle right, written at-from-to: standing on A, backsight B, turn right to P", "<code>A A-B-P 35-32-04</code>"],
        ["D", "Horizontal distance", "<code>D A-P 860.187</code>"],
        ["B", "Bearing or azimuth", "<code>B A-B N9-27-44E</code> (no spaces)"],
        ["M", "Angle and distance on one line", "<code>M A-B-P 35-32-04 860.187</code>"],
        ["P", "Approximate coordinates, if the tool asks for them", "<code>P Q 5000 10800</code>"]
    ])}
                <p>A last number on an A, D or B line is that measurement's own standard error, in seconds or feet. Reduce slope distances to horizontal first, and to grid if the control is State Plane.</p>
                <h4>What the results mean</h4>
                ${table(["Result", "Meaning"], [
        ["Redundancy", "How many measurements you have beyond the minimum. Zero means nothing is checked."],
        ["S0", "About 1 when the measurements are as good as the standard errors say"],
        ["Chi-square 95%", "Pass: the measurements agree with the standard errors. Fail high: a blunder, or standard errors that are too small. Fail low: standard errors that are too large."],
        ["Residual", "Adjusted minus measured"],
        ["Standardized", "The residual compared with what is expected. Over 3 deserves a look. Fix the largest first, then run again; one blunder makes its neighbours look bad."],
        ["No check", "Nothing else tests this measurement. A blunder in it would not show."],
        ["95% ellipse", "The half-lengths of the region the point falls in 95 times out of 100, and the azimuth of the long one"],
        ["Precision 1:15,000", "Traverse length divided by misclosure"]
    ])}
                ${wrong([
        ["The test fails high", "Check the measurement with the largest standardized residual against the field book. Don't just raise the standard errors until it passes."],
        ["“Can't work out where … is”", "A point name is mistyped, or the point needs a P line"],
        ["“The adjustment doesn't settle”", "There is a large blunder, such as a wrong point name or a swapped angle"],
        ["Precision is poor", "Check for a dropped tape length or a mistyped angle before balancing"]
    ])}
                <h4>Method and limits</h4>
                <p>Horizontal only, up to 300 new points. Control is held fixed. Centering error is included in each angle and distance. When the test fails high, the ellipses are enlarged by S0. GNSS vectors, elevations and slope reductions aren't included. The compass and transit rules spread the closing error, blunders included; balance the angles first.</p>`
        },
        {
            id: "field-cogo", title: "Field COGO", tab: "tab-field-cogo", html: `
                <h4>When to use it</h4>
                <p>For the quick calculations that come up at the tripod.</p>
                ${steps([
        "Load the points you want to use by number. Or type a coordinate as <code>N, E</code> wherever a point is asked for.",
        "Pick a calculator, fill in the form and press <em>Compute</em> (or Enter).",
        "To keep a new point, give it a number and a code, then press <em>Store</em>. An existing number is refused.",
        "The <em>Tape</em> keeps every calculation until you clear it or reload. Save it with the field notes."
    ])}
                <h4>What the results mean</h4>
                ${table(["Calculator", "Gives you"], [
        ["Inverse", "Bearing, azimuth and distance between two points, with the grade if both have elevations"],
        ["Sideshot", "A new point from a direction, or from a backsight and an angle right"],
        ["Trig elevation", "Horizontal distance and elevation from a zenith angle and slope distance, with curvature and refraction"],
        ["Direction × direction", "The point where two lines cross"],
        ["Direction × distance", "Where a line meets a distance from another point. Usually two answers."],
        ["Distance × distance", "Where two ties meet. Solution 1 is left of the line from the first point to the second."],
        ["Point to line", "How far along the line, and how far left or right of it"],
        ["Resection", "Where the instrument is. With distances, two marks work and three give a check. With angles only, use exactly three marks."],
        ["Curve", "Every part of a circular curve from two of them, one being the radius or delta"],
        ["Area", "Area and perimeter of a straight-sided figure"]
    ])}
                ${wrong([
        ["Two solutions", "Both fit the numbers. Pick the one that matches the ground, and tape a third tie to be sure."],
        ["“The two directions are parallel”", "They never meet. Check for a reversed bearing."],
        ["Resection: “on one circle”", "The station and the marks are on the danger circle, where no answer is reliable. Use another mark or measure a distance."],
        ["Large resection residuals", "A mark is misnumbered, disturbed or misread"],
        ["An angle is slightly off", "Check the DD.MMSS setting"]
    ])}
                <h4>Method and limits</h4>
                <p>Plane geometry on the coordinates given. Distances must be on the same grid or ground basis as the points. A two-mark resection has one spare measurement, a weak check: use three marks for control.</p>`
        },
        {
            id: "geo-export", title: "Field Map Export", tab: "tab-geo-export", html: `
                <h4>When to use it</h4>
                <p>To see the job on Google Earth or a phone map, to give a crew something to search with, or to bring recon points back into State Plane.</p>
                ${steps([
        "Choose the zone and units of the coordinates. Florida East, US survey feet is set to start.",
        "Load the points and press <em>Convert</em>.",
        "Compare a latitude and longitude with a place you know before sending the file out.",
        "Download the file you need."
    ])}
                ${table(["File", "For"], [["KML", "Google Earth and most phone map apps"], ["GPX", "Handheld GPS units and hiking apps"], ["GeoJSON", "QGIS, ArcGIS and web maps"], ["Lat/long CSV", "Spreadsheets"]])}
                <p>Coded lines (<code>EOP B … EOP E</code>) are included as lines. Curves are drawn as straight pieces between shots.</p>
                <h4>Walk to a point</h4>
                <p>On a phone or tablet, choose a point and press <em>Start</em>, then allow location. The page shows the distance and compass direction. Directions are from true north, so a magnetic compass will differ by the local declination. GPS stops when you press <em>Stop</em> or leave the tab. Your position isn't saved or sent.</p>
                <h4>Bringing points back</h4>
                <p>Open a KML, GPX or GeoJSON file, or a CSV with <code>Latitude</code> and <code>Longitude</code> columns, and press <em>Convert to State Plane</em>. Treat phone positions as recon only.</p>
                <h4>What the results mean</h4>
                <p>Latitude and longitude are NAD 83. Phones and Google Earth use WGS 84, which differs by about a metre (3 to 4 feet) in Florida, and the phone's own error is usually 10 to 30 feet. This is for <strong>finding</strong> points, never for setting them.</p>
                ${wrong([
        ["“Fall outside this zone”", "The zone or units are wrong, N and E are swapped, or the points are on a local system"],
        ["The points are miles off but in the zone", "Wrong units or wrong zone"],
        ["Location is blocked", "Allow location for this site in the browser's settings. It needs a secure (https) page."],
        ["Accuracy is poor", "Step away from trees and buildings, and wait a minute"]
    ])}
                <h4>Method and limits</h4>
                <p>Uses the same State Plane projections as Design Overlay. Elevations are carried as typed, on whatever datum you loaded. Google Earth draws the points on its own ground surface.</p>`
        }
    ];

    const words = html => html.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").toLowerCase();
    /** Ids of the sections that contain the text, in order. Blank finds them all. */
    function search(text) {
        const q = String(text || "").trim().toLowerCase();
        return SECTIONS.filter(s => !q || words(`${s.title} ${s.html}`).includes(q)).map(s => s.id);
    }

    // ── Render ──────────────────────────────────────────────────────────────

    const $ = id => document.getElementById(id);
    function render() {
        const root = $("field-guide-root");
        if (!root) return;
        window.setSafeHTML(root, `<div class="card glass fg-wrap ft"><div class="ft-row"><div class="ft-field"><label for="fg-search">Search this guide</label><input type="search" id="fg-search" class="form-input" placeholder="e.g. check shot"></div><button type="button" class="btn btn-secondary btn-sm" id="fg-print"><i class="fa-solid fa-print" aria-hidden="true"></i> Print</button></div>
            <p id="fg-count" class="ft-hint" role="status"></p>
            <nav class="fg-toc" aria-label="Guide sections">${SECTIONS.map(s => `<a href="#fg-${s.id}" data-fg="${s.id}">${s.title.replace(/&/g, "&amp;")}</a>`).join("")}</nav>
            ${SECTIONS.map(s => `<section class="help-section" id="fg-${s.id}" tabindex="-1"><h3>${s.title.replace(/&/g, "&amp;")}</h3>${s.tab ? `<button type="button" class="ft-guide" data-open="${s.tab}">Open this tool</button>` : ""}${s.html}</section>`).join("")}</div>`);
    }
    function filter() {
        const q = $("fg-search").value, hit = search(q);
        SECTIONS.forEach(s => { const on = hit.includes(s.id); $(`fg-${s.id}`).hidden = !on; document.querySelector(`[data-fg="${s.id}"]`).hidden = !on; });
        $("fg-count").textContent = q.trim() ? (hit.length ? `${hit.length} section(s) mention “${q.trim()}”.` : `Nothing mentions “${q.trim()}”.`) : "";
    }
    /** Show the guide at one section. */
    function open(topic) {
        const tab = document.querySelector('.nav-btn[data-tab="tab-field-guide"]'), box = $("fg-search");
        if (tab) tab.click();
        if (box && box.value) { box.value = ""; filter(); }
        const el = $(`fg-${topic}`);
        if (el) window.setTimeout(() => { el.scrollIntoView({ block: "start" }); el.focus({ preventScroll: true }); }, 60);
    }

    const Plugin = {
        init() { render(); },
        setupEvents() {
            const root = $("field-guide-root");
            if (!root) return;
            $("fg-search")?.addEventListener("input", filter);
            $("fg-print")?.addEventListener("click", () => window.print());
            root.addEventListener("click", ev => {
                const link = ev.target.closest("[data-fg]"), tool = ev.target.closest("[data-open]");
                if (ev.target.closest("[data-clear-all]")) { window.FieldKit.clearAll(); return; }
                if (link) { ev.preventDefault(); open(link.dataset.fg); }
                else if (tool) document.querySelector(`.nav-btn[data-tab="${tool.dataset.open}"]`)?.click();
            });
        }
    };
    window.FieldGuide = { SECTIONS, search, open };
    if (window.PluginRegistry) window.PluginRegistry.register(MANIFEST, Plugin);
})();
