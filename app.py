from flask import Flask, render_template, jsonify
import requests
import xml.etree.ElementTree as ET
import traceback

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/releases")
def get_releases():
    try:
        response = requests.get(FEED_URL, timeout=15)
        response.raise_for_status()
        
        # Parse XML from bytes to handle encoding correctly
        root = ET.fromstring(response.content)
        
        # Atom Namespace
        namespaces = {'atom': 'http://www.w3.org/2005/Atom'}
        
        releases = []
        for entry in root.findall('atom:entry', namespaces):
            title_el = entry.find('atom:title', namespaces)
            id_el = entry.find('atom:id', namespaces)
            updated_el = entry.find('atom:updated', namespaces)
            
            # Find the link with rel="alternate" or default to any link
            link_el = entry.find('atom:link[@rel="alternate"]', namespaces)
            if link_el is None:
                link_el = entry.find('atom:link', namespaces)
            
            content_el = entry.find('atom:content', namespaces)
            
            title = title_el.text.strip() if title_el is not None and title_el.text else "No Title"
            entry_id = id_el.text.strip() if id_el is not None and id_el.text else ""
            updated = updated_el.text.strip() if updated_el is not None and updated_el.text else ""
            
            link = ""
            if link_el is not None:
                link = link_el.attrib.get('href', '').strip()
                
            content = content_el.text.strip() if content_el is not None and content_el.text else ""
            
            releases.append({
                'id': entry_id,
                'title': title,
                'updated': updated,
                'link': link,
                'content': content
            })
            
        return jsonify({
            'success': True,
            'releases': releases
        })
    except Exception as e:
        traceback.print_exc()
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

if __name__ == "__main__":
    app.run(debug=True, port=5000)
