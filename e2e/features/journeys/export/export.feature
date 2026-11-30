@export
Feature: Exporting the survey report
  As a survey admin
  I want to download the survey report
  So that I can share the results, photos and flight paths

  # Saving to Files and inspecting the download needs the iOS simulator's file
  # system; on Android only the share sheet is checked.
  @ios-only
  Scenario: Admin downloads a report with images, a spreadsheet and the flight paths
    Given an admin has set up the survey "Boundary walk" in "SW1A 1AA" with a red line boundary and lead surveyor "Alice" pinned on it
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    And the lead surveyor "Alice" has completed every setup step
    And the surveyor starts a "Common Pipistrelle" observation
    And draws an overhead flight path on the red line boundary
    And fills in the observation with:
      | Seen      | 2  |
      | Frequency | 45 |
    And saves the observation
    And the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    When the admin exports the survey report and saves it to Files
    Then the export is named after the survey "Boundary walk" in "SW1A 1AA"
    And the export contains:
      | flight-paths.html |
      | survey-data.xlsx  |
      | media/boundary.*  |
      | media/loc_*.jpg   |
      | media/equip_*.jpg |
    And every image in the export opens
    And the spreadsheet has the sheets "Overview", "Surveyor 1 - Alice", "Chronological"
    And the spreadsheet's "Overview" sheet shows:
      | Survey   | Boundary walk |
      | Postcode | SW1A 1AA      |
    And the spreadsheet's "Surveyor 1 - Alice" sheet has an observation with:
      | Species         | Common Pipistrelle |
      | Seen            | 2                  |
      | Frequency (kHz) | 45                 |
      | Overhead path   | 1A                 |
    And the HTML report opens in a browser with the title "Boundary walk", its images and a flight path

  @android-only
  Scenario: Admin shares the survey report
    Given an admin has set up the survey "Dusk count" in "SW1A 1AA" with lead surveyor "Alice"
    And the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    And the admin reopens the survey with their admin code
    When the admin exports the survey report
    Then the share sheet opens
